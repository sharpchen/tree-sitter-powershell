#include <stdbool.h>
#include <stdint.h>
#include <wctype.h>

#include "identifier_chars.h"
#include "identifier_starter_chars.h"
#include "tree_sitter/parser.h"
#include "variable_name_chars.h"

enum TokenType {
  DOLLAR_LBRACE_ADJACENT,
  VARIABLE_NAMESPACE,
  VARIABLE_SCOPE,
  CONCAT,
  BARE_DOLLAR,
  LABEL,
  LEADING_PIPE_CONTINUATION,
  REDIRECTION_DESCRIPTOR
};

static inline bool is_horizontal_wspace(int32_t ch)
{
  return ch != '\r' && ch != '\n' && iswspace(ch);
}

static inline void skip(TSLexer* lexer)
{
  lexer->advance(lexer, true);
}

static inline void advance(TSLexer* lexer)
{
  lexer->advance(lexer, false);
}

static inline bool is_loop_kw_char(int32_t ch)
{
  // clang-format off
  switch (ch) {
    case 's': case 'w': case 'i': case 't': case 'c': case 'h':
    case 'f': case 'o': case 'r':
    case 'e': case 'a': // case 'c': case 'h':
     /* case 'w': case 'h': case 'i': */ case 'l': /* case 'e': */
    case 'd': // case 'o':
      return true;
    default:
      return false;
  }
  // clang-format on
}

static bool scan_label(void* payload, TSLexer* lexer, const bool* valid_symbols)
{
  while (iswspace(lexer->lookahead)) skip(lexer);
  if (lexer->lookahead != ':') return false;
  advance(lexer);  // consume :
  // label and colon must be adjacent, that's why this scanner is required
  // if it's not a valid label char, fail
  if (!is_identifier_starter_char(lexer->lookahead)) return false;

  static const char* const keywords[] = {
      "switch",
      "for",
      "foreach",
      "while",
      "do",
  };

  const unsigned count = sizeof(keywords) / sizeof(keywords[0]);
  bool keyword_matches[count];
  for (unsigned i = 0; i < count; i++) keyword_matches[i] = true;

  unsigned pos = 0;

  // consume label name
  advance(lexer);  // consume label starter char
  while (is_identifier_char(lexer->lookahead)) advance(lexer);
  lexer->mark_end(lexer);

  // NOTE: there can be comments between label and keyword(e.g. :outer <##> while ...)
  // that would require a dedicated function to skip
  // but I don't want to handle it for now as it's rare
  // NOTE: don't use "skip" after mark_end
  while (iswspace(lexer->lookahead)) advance(lexer);

  // now try peek the keyword
  while (is_loop_kw_char(lexer->lookahead)) {
    for (unsigned i = 0; i < count; i++) {
      if (keyword_matches[i]
          && (keywords[i][pos] == '\0'
              || towlower((wint_t)lexer->lookahead) != (wint_t)keywords[i][pos])) {
        keyword_matches[i] = false;
      }
    }
    pos++;
    advance(lexer);
  }

  if (pos == 0) return false;

  for (unsigned i = 0; i < count; i++) {
    // when the keyword matches exactly, the "label" is now a true label
    // (otherwise it should be interpreted as command name)
    if (keyword_matches[i] && keywords[i][pos] == '\0') {
      lexer->result_symbol = LABEL;
      return true;
    }
  }

  return false;
}

static bool scan_variable_qualifier(void* payload, TSLexer* lexer, const bool* valid_symbols)
{
  static const char* const scopes[] = {
      "global",
      "local",
      "private",
      "script",
      "using",
  };

  const unsigned scope_count = sizeof(scopes) / sizeof(scopes[0]);
  bool scope_matches[scope_count];
  for (unsigned i = 0; i < scope_count; i++) scope_matches[i] = true;

  unsigned pos = 0;

  // NOTE: variable namespace/scope share same pattern of variable name
  // for each char consumed, we check if it's identical(insensitive) to current char of any scope
  // if not, exclude the scope
  while (is_variable_name_char(lexer->lookahead)) {
    for (unsigned i = 0; i < scope_count; i++) {
      if (scope_matches[i]
          && (scopes[i][pos] == '\0'
              || towlower((wint_t)lexer->lookahead) != (wint_t)scopes[i][pos])) {
        scope_matches[i] = false;
      }
    }
    pos++;
    advance(lexer);
  }

  if (pos == 0 || lexer->lookahead != ':') return false;
  advance(lexer);
  // if char after : is not a variable char,
  // (e.g. another :, which should be :: accessor)
  // invalid!
  if (!is_variable_name_char(lexer->lookahead)) return false;

  bool is_scope = false;
  for (unsigned i = 0; i < scope_count; i++) {
    // if every char matches, with same length of the scope
    if (scope_matches[i] && scopes[i][pos] == '\0') {
      is_scope = true;
      break;
    }
  }

  lexer->result_symbol = is_scope ? VARIABLE_SCOPE : VARIABLE_NAMESPACE;
  lexer->mark_end(lexer);
  return true;
}

static bool scan_dollar_left_brace_adjacent(
    void* payload, TSLexer* lexer, const bool* valid_symbols)
{
  // The dispatcher has already consumed '$'.
  if (!valid_symbols[DOLLAR_LBRACE_ADJACENT]) return false;
  if (lexer->lookahead != '{') return false;

  advance(lexer);

  // if whitespace exist after {, match fail
  if (iswspace(lexer->lookahead)) return false;

  lexer->result_symbol = DOLLAR_LBRACE_ADJACENT;
  lexer->mark_end(lexer);

  return true;
}

static bool scan_concat(void* payload, TSLexer* lexer, const bool* valid_symbols)
{
  if (lexer->eof(lexer) || iswspace(lexer->lookahead)) return false;

  switch (lexer->lookahead) {
    case ';':  // terminator
    case ',':  // argument separator
    case '&':  // background operator/command chaining
    case '|':  // pipe/command chaining
    case '(':
    case ')':
    case '{':
    case '}':
      return false;
    default:
      lexer->result_symbol = CONCAT;
      return true;
  }
}

static inline bool is_bare_dollar_boundary(int32_t ch)
{
  switch (ch) {
    // comma separated list can terminate a generic_token
    // e.g. echo foo, 'bar'
    case ',':
    // command terminator
    case ';':
    case '|':
    case '&':
    case '}':
    case ')':
    // double quotes
    case '"':
    case 0x201c:
    case 0x201d:
    case 0x201e:
    // single quotes
    case '\'':
    case 0x2018:
    case 0x2019:
    case 0x201a:
    case 0x201b:
      return true;
    default:
      return false;
  }
}

static bool scan_bare_dollar(void* payload, TSLexer* lexer, const bool* valid_symbols)
{
  // The dispatcher has already consumed '$'.
  if (!valid_symbols[BARE_DOLLAR]) return false;

  if (is_variable_name_char(lexer->lookahead)) return false;

  switch (lexer->lookahead) {
    // preserved variable name
    case '$':
    case '^':
    case '?':
    // should leave to variable and sub expression
    case '{':
    case '(':
      return false;
  }

  // Leave $-prefixed generic tokens such as $#, $% and $:... to the regex.
  // Emit only when the next character cannot continue such a token.
  if (!lexer->eof(lexer) && !iswspace(lexer->lookahead)
      && !is_bare_dollar_boundary(lexer->lookahead))
    return false;

  lexer->result_symbol = BARE_DOLLAR;
  lexer->mark_end(lexer);

  return true;
}

static bool scan_leading_pipe_continuation(void* payload, TSLexer* lexer, const bool* valid_symbols)
{
  if (!valid_symbols[LEADING_PIPE_CONTINUATION]) return false;
  // ... ^ ... \n
  // ... | command
  while (is_horizontal_wspace(lexer->lookahead)) skip(lexer);

  if (lexer->lookahead == '\r') {
    skip(lexer);
    if (lexer->lookahead == '\n') skip(lexer);
  } else if (lexer->lookahead == '\n') {
    skip(lexer);
  } else {
    // if no new line after spaces, it's not a continuation
    return false;
  }

  while (is_horizontal_wspace(lexer->lookahead)) skip(lexer);

  if (lexer->lookahead != '|') return false;

  advance(lexer);
  lexer->result_symbol = LEADING_PIPE_CONTINUATION;
  lexer->mark_end(lexer);

  return true;
}

static bool scan_redirection_descriptor(void* payload, TSLexer* lexer, const bool* valid_symbols)
{
  if (!valid_symbols[REDIRECTION_DESCRIPTOR]) return false;

  while (is_horizontal_wspace(lexer->lookahead)) skip(lexer);

  switch (lexer->lookahead) {
    case '*':
    case '1':
    case '2':
    case '3':
    case '4':
    case '5':
    case '6':
      break;
    default:
      return false;
  }

  advance(lexer);  // consume descriptor

  // next immediate char must be > otherwise not a redirection
  if (lexer->lookahead != '>') return false;

  lexer->result_symbol = REDIRECTION_DESCRIPTOR;
  lexer->mark_end(lexer);
  return true;
}

bool tree_sitter_powershell_external_scanner_scan(
    void* payload, TSLexer* lexer, const bool* valid_symbols)
{
  // CONCAT describes adjacency and must win over tokens that consume the same
  // first character, such as `${` in command-name concatenation.
  if (valid_symbols[CONCAT] && scan_concat(payload, lexer, valid_symbols)) {
    return true;
  }

  if (valid_symbols[LABEL] && scan_label(payload, lexer, valid_symbols)) return true;

  // the two both consume $, should be in same branch
  if ((valid_symbols[BARE_DOLLAR] || valid_symbols[DOLLAR_LBRACE_ADJACENT])
      && lexer->lookahead == '$') {
    // Consume '$' once and share it with the specialized scanners.
    advance(lexer);

    if (valid_symbols[DOLLAR_LBRACE_ADJACENT] && lexer->lookahead == '{')
      // fail fast as it can consume further
      return scan_dollar_left_brace_adjacent(payload, lexer, valid_symbols);

    if (valid_symbols[BARE_DOLLAR]) return scan_bare_dollar(payload, lexer, valid_symbols);

    return false;
  }

  if ((valid_symbols[VARIABLE_SCOPE] || valid_symbols[VARIABLE_NAMESPACE])
      && scan_variable_qualifier(payload, lexer, valid_symbols))
    return true;

  // Redirection is tried before the leading-pipe continuation because the
  // latter skips horizontal whitespace and a newline. A failed probe must not
  // prevent a redirection descriptor from being recognized in the same state.
  if (valid_symbols[REDIRECTION_DESCRIPTOR] || valid_symbols[LEADING_PIPE_CONTINUATION]) {
    if (valid_symbols[REDIRECTION_DESCRIPTOR]
        && scan_redirection_descriptor(payload, lexer, valid_symbols))
      return true;
    return scan_leading_pipe_continuation(payload, lexer, valid_symbols);
  }

  return false;
}

void* tree_sitter_powershell_external_scanner_create()
{
  return NULL;
}

void tree_sitter_powershell_external_scanner_destroy(void* payload) {}

unsigned tree_sitter_powershell_external_scanner_serialize(void* payload, char* buffer)
{
  return 0;
}

void tree_sitter_powershell_external_scanner_deserialize(
    void* payload, const char* buffer, unsigned length)
{
}
