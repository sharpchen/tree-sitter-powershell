#include <stdbool.h>
#include <wctype.h>

#include "tree_sitter/parser.h"
#include "variable_name_chars.h"

enum TokenType {
  DOLLAR_LBRACE_ADJACENT,
  VARIABLE_NAMESPACE,
  VARIABLE_SCOPE,
};

static inline void skip(TSLexer* lexer)
{
  lexer->advance(lexer, true);
}

static inline void advance(TSLexer* lexer)
{
  lexer->advance(lexer, false);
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
  if (!valid_symbols[DOLLAR_LBRACE_ADJACENT]) return false;

  while (iswspace(lexer->lookahead)) skip(lexer);  // skip ws before the token

  if (lexer->lookahead != '$') return false;

  advance(lexer);

  if (lexer->lookahead != '{') return false;

  advance(lexer);

  // if whitespace exist after {, match fail
  if (iswspace(lexer->lookahead)) return false;

  lexer->result_symbol = DOLLAR_LBRACE_ADJACENT;
  lexer->mark_end(lexer);

  return true;
}

bool tree_sitter_powershell_external_scanner_scan(
    void* payload, TSLexer* lexer, const bool* valid_symbols)
{
  if (valid_symbols[DOLLAR_LBRACE_ADJACENT]
      && scan_dollar_left_brace_adjacent(payload, lexer, valid_symbols))
    return true;

  if ((valid_symbols[VARIABLE_SCOPE] || valid_symbols[VARIABLE_NAMESPACE])
      && scan_variable_qualifier(payload, lexer, valid_symbols))
    return true;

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
