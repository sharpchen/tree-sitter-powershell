#include <stdbool.h>
#include <stdint.h>
#include <string.h>
#include <wctype.h>

#include "char_traits.h"
#include "generic_token_chars.h"
#include "identifier_chars.h"
#include "identifier_starter_chars.h"
#include "tree_sitter/parser.h"
#include "variable_name_chars.h"

enum TokenType {
  DOLLAR_LBRACE_ADJACENT,
  SIMPLE_VARIABLE_SPECIAL,
  SIMPLE_VARIABLE_NAMESPACE,
  SIMPLE_VARIABLE_SCOPE,
  BRACED_VARIABLE_NAMESPACE,
  BRACED_VARIABLE_SCOPE,
  CONCAT,
  BARE_DOLLAR_ARGUMENT,
  LABEL,
  LEADING_PIPE_CONTINUATION,
  REDIRECTION_DESCRIPTOR,
  COMMAND_NAME_NUMBER_OR_UNARY_START,
  METHOD_PARAMETER_EQUAL,
  COMMAND_PARAMETER,
  IMMEDIATE_LEFT_CURLY_BRACE,
  DOT_MEMBER_ACCESSOR,
  ELEMENT_ACCESSOR_LEFT_BRACKET,
  COMMAND_NAME_GT_LT_START,
  BARE_DOLLAR_STRING_CONTENT,
  CONDITIONAL_ACCESS_QUESTION_MARK,
};

/**
 * @brief Return true if and only if the first `n` bytes are identical(case-insensitive) from both
 * `buf` and `keyword`
 *
 * @param buf
 * @param n the number of bytes to compare
 * @param keyword case-insensitive keyword
 * @return bool
 */
static bool buf_equals_ci(const char* buf, size_t n, const char* keyword)
{
  size_t klen = strlen(keyword);
  if (n != klen) return false;
  for (size_t i = 0; i < n; i++) {
    if (towlower((unsigned char)buf[i]) != towlower((unsigned char)keyword[i])) return false;
  }
  return true;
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
    case 'S': case 'W': case 'I': case 'T': case 'C': case 'H':
    case 'f': case 'o': case 'r':
    case 'F': case 'O': case 'R':
    case 'e': case 'a': // case 'c': case 'h':
    case 'E': case 'A': // case 'C': case 'H':
     /* case 'w': case 'h': case 'i': */ case 'l': /* case 'e': */
     /* case 'W': case 'H': case 'I': */ case 'L': /* case 'E': */
    case 'd': // case 'o':
    case 'D': // case 'O':
      return true;
    default:
      return false;
  }
  // clang-format on
}

static bool scan_label(void* payload, TSLexer* lexer, const bool* valid_symbols)
{
  while (!lexer->eof(lexer) && iswspace(lexer->lookahead)) skip(lexer);
  if (lexer->lookahead != ':') return false;
  advance(lexer);  // consume :
  // label and colon must be adjacent, that's why this scanner is required
  // if it's not a valid label char, fail
  // see:
  // https://github.com/PowerShell/PowerShell/blob/dcf67544451425c98580d79a8381e9a07775c86d/src/System.Management.Automation/engine/parser/tokenizer.cs#L4579-L4579
  if (!is_identifier_starter_char(lexer->lookahead)) return false;

  static const char* const keywords[] = {
      "switch",
      "for",
      "foreach",
      "while",
      "do",
  };

  const unsigned count = sizeof(keywords) / sizeof(keywords[0]);
  // NOTE: MSVC doesn't support VLA, we need to inline the count here
  bool keyword_matches[sizeof(keywords) / sizeof(keywords[0])];
  for (unsigned i = 0; i < count; i++) keyword_matches[i] = true;

  unsigned pos = 0;

  // consume label name
  advance(lexer);  // consume label starter char
  // https://github.com/PowerShell/PowerShell/blob/dcf67544451425c98580d79a8381e9a07775c86d/src/System.Management.Automation/engine/parser/tokenizer.cs#L4593-L4593
  while (!lexer->eof(lexer) && is_identifier_char(lexer->lookahead)) advance(lexer);
  lexer->mark_end(lexer);

  // NOTE: there can be comments between label and keyword(e.g. :outer <##> while ...)
  // that would require a dedicated function to skip
  // but I don't want to handle it for now as it's rare
  // NOTE: don't use "skip" after mark_end
  // NOTE: can cross multiple new lines, hence iswspace used here
  while (!lexer->eof(lexer) && iswspace(lexer->lookahead)) advance(lexer);

  // now try peek the keyword
  while (!lexer->eof(lexer) && is_loop_kw_char(lexer->lookahead)) {
    for (unsigned i = 0; i < count; i++) {
      if (keyword_matches[i]
          && (keywords[i][pos] == '\0' || towlower(lexer->lookahead) != keywords[i][pos])) {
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

/**
 * @brief scan variable qualifier(scope or namespace) for both simple variable and braced variable
 *
 * @param is_simple whether scanning for simple_variable
 * @return bool
 */
static bool scan_variable_qualifier(
    void* payload, TSLexer* lexer, const bool* valid_symbols, bool is_simple)
{
  static const char* const scopes[] = {
      "global",
      "local",
      "private",
      "script",
      "using",
  };

  const unsigned scope_count = sizeof(scopes) / sizeof(scopes[0]);
  // NOTE: MSVC doesn't support VLA, we need to inline the count here
  bool scope_matches[sizeof(scopes) / sizeof(scopes[0])];
  for (unsigned i = 0; i < scope_count; i++) scope_matches[i] = true;

  unsigned pos = 0;

  // NOTE: variable namespace/scope share same pattern of variable name
  // for each char consumed, we check if it's identical(insensitive) to current char of any scope
  // if not, exclude the scope
  while (!lexer->eof(lexer) && is_variable_name_char(lexer->lookahead)) {
    for (unsigned i = 0; i < scope_count; i++) {
      if (scope_matches[i]
          && (scopes[i][pos] == '\0' || towlower(lexer->lookahead) != scopes[i][pos])) {
        scope_matches[i] = false;
      }
    }
    pos++;
    advance(lexer);
  }

  if (pos == 0 || lexer->lookahead != ':') return false;
  // NOTE: unfortunately we have to consume : here as part of the scope node
  // because once it's reduced tree-sitter can't backtrack
  // so skip() won't help here
  // we can't make the : as a standalone punctuation because it requires later context
  // to determine it's a valid scope
  advance(lexer);
  // if char after : is not a variable char,
  // (e.g. another :, which should be :: accessor)
  // invalid!
  if (is_simple && !is_variable_name_char(lexer->lookahead)) return false;

  // intentionally we don't check lookahead after : for braced variable
  // because it allows almost every Unicode char except immediate }
  // if we return false for } then ${local:} won't contain ERROR
  // so we keep it clean here to let the internal rule to generate expected ERROR
  if (!is_simple) {}

  bool is_scope = false;
  for (unsigned i = 0; i < scope_count; i++) {
    // if every char matches, with same length of the scope
    if (scope_matches[i] && scopes[i][pos] == '\0') {
      is_scope = true;
      break;
    }
  }

  if (is_simple) {
    lexer->result_symbol = is_scope ? SIMPLE_VARIABLE_SCOPE : SIMPLE_VARIABLE_NAMESPACE;
  } else {
    lexer->result_symbol = is_scope ? BRACED_VARIABLE_SCOPE : BRACED_VARIABLE_NAMESPACE;
  }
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

static bool scan_simple_variable_special(void* payload, TSLexer* lexer, const bool* valid_symbols)
{
  if (!valid_symbols[SIMPLE_VARIABLE_SPECIAL]) return false;

  switch (lexer->lookahead) {
    case '$':
    case '?':
    case '^':
      advance(lexer);
      lexer->result_symbol = SIMPLE_VARIABLE_SPECIAL;
      lexer->mark_end(lexer);
      return true;
    default:
      return false;
  }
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

static inline bool is_bare_dollar_string_content_boundary(int32_t ch)
{
  switch (ch) {
    case '{':
    case '(':
    case '$':
    case '?':
    case '^':
      return false;
  }

  if (is_variable_name_char(ch)) return false;

  return true;
}

static inline bool is_bare_dollar_argument_boundary(int32_t ch)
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

static bool scan_bare_dollar_argument(void* payload, TSLexer* lexer, const bool* valid_symbols)
{
  // The dispatcher has already consumed '$'.
  if (!valid_symbols[BARE_DOLLAR_ARGUMENT]) return false;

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
      && !is_bare_dollar_argument_boundary(lexer->lookahead))
    return false;

  lexer->result_symbol = BARE_DOLLAR_ARGUMENT;
  lexer->mark_end(lexer);

  return true;
}

static bool scan_bare_dollar_string_content(
    void* payload, TSLexer* lexer, const bool* valid_symbols)
{
  if (!valid_symbols[BARE_DOLLAR_STRING_CONTENT]) return false;

  // $ consumed at use site
  if (is_bare_dollar_string_content_boundary(lexer->lookahead)) {
    lexer->result_symbol = BARE_DOLLAR_STRING_CONTENT;
    lexer->mark_end(lexer);
    return true;
  }

  return false;
}

static bool scan_leading_pipe_continuation(void* payload, TSLexer* lexer, const bool* valid_symbols)
{
  if (!valid_symbols[LEADING_PIPE_CONTINUATION]) return false;
  // ... ^ ... \n
  // ... | command
  while (!lexer->eof(lexer) && ps_is_whitespace(lexer->lookahead)) skip(lexer);

  if (lexer->lookahead == '\r') {
    skip(lexer);
    if (lexer->lookahead == '\n') skip(lexer);
  } else if (lexer->lookahead == '\n') {
    skip(lexer);
  } else {
    // if no new line after spaces, it's not a continuation
    return false;
  }

  while (!lexer->eof(lexer) && ps_is_whitespace(lexer->lookahead)) skip(lexer);

  if (lexer->lookahead != '|') return false;

  advance(lexer);
  lexer->result_symbol = LEADING_PIPE_CONTINUATION;
  lexer->mark_end(lexer);

  return true;
}

static bool scan_redirection_descriptor(void* payload, TSLexer* lexer, const bool* valid_symbols)
{
  if (!valid_symbols[REDIRECTION_DESCRIPTOR]) return false;

  while (!lexer->eof(lexer) && ps_is_whitespace(lexer->lookahead)) skip(lexer);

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

static bool scan_command_name_number_or_unary_start(
    void* payload, TSLexer* lexer, const bool* valid_symbols, bool* consumed)
{
  *consumed = false;
  if (!valid_symbols[COMMAND_NAME_NUMBER_OR_UNARY_START]) return false;
  while (!lexer->eof(lexer) && ps_is_whitespace(lexer->lookahead)) skip(lexer);

  // +, dash and ! are special unary operator that can potentially start a bare command name
  // the command unary never start a command name so not included here.
  // number literal can also start a command name
  if (!iswdigit(lexer->lookahead) && lexer->lookahead != '.' && !ps_is_dash(lexer->lookahead)
      && lexer->lookahead != '!' && lexer->lookahead != '+')
    return false;

  if (iswdigit(lexer->lookahead) || lexer->lookahead == '.') {
    *consumed = true;
    goto SCAN_NUMBER;
  }

  /**
   * scan unary operator
   */

  int32_t op = lexer->lookahead;
  advance(lexer);  // consume unary op
  *consumed = true;
  // if more than one unary operator exist, it's never a command name
  switch (lexer->lookahead) {
    case '+':
    case '!':
      return false;
    default:
      if (ps_is_dash(lexer->lookahead)) return false;
  }

  // if operator has a whitespace or new line followed,
  // it should be a continuation of unary expression
  // eof after op is continuation of unary expression
  if (lexer->eof(lexer) || iswspace(lexer->lookahead)) return false;

  // if it has number start after unary operator
  // go scan number since unary op plus a valid number
  // is also a valid expression, it would also need to consume at least
  // one more generic token char to be a command name
  if (iswdigit(lexer->lookahead) || lexer->lookahead == '.') goto SCAN_NUMBER;

  // a command name can start with AT MOST one unary op (- or + or !)
  // e.g. +1de +.1de
  switch (op) {
    case '+':
      // + can never start a bare command name unless it has a valid number followed
      // so if it has no digit or dot followed, abort immediately
      // e.g. +foo
      if (!iswdigit(lexer->lookahead) && lexer->lookahead != '.') return false;
      break;
    default:
      // - and ! allow generic token chars following
      // e.g. -foo
      if (!ps_is_dash(op)) break;
      static const char* const dash_unary_op_names[] = {
          "not",
          "bnot",
          "join",
          "split",
          "isplit",
          "csplit",
      };
    case '!':
      if (ps_is_dash(op)) {
        const unsigned op_name_count = sizeof(dash_unary_op_names) / sizeof(dash_unary_op_names[0]);
        // longest operator name is csplit, which is 6 chars
        // buf should be big enough just in case
        char buf[6 + 1 + 1];
        size_t len = 0;

        // consume chars after -
        while (!lexer->eof(lexer) && is_generic_token_char(lexer->lookahead)) {
          if (len < 6) {
            buf[len++] = (char)lexer->lookahead;
            // for each consume we check if any operator name
            // already matches with current state of buf
            // this fortunately works because current unary keyword operators
            // doesn't have any overlap from start
            for (unsigned i = 0; i < op_name_count; i++) {
              if (buf_equals_ci(buf, len, dash_unary_op_names[i])) {
                // lookahead added to buf but not consumed yet
                // we need to advance here to peek after the valid op
                advance(lexer);
                // if next char after a valid unary keyword operator
                // is not a-zA-Z, it's not a command name
                // see:
                // https://github.com/PowerShell/PowerShell/blob/dcf67544451425c98580d79a8381e9a07775c86d/src/System.Management.Automation/engine/parser/tokenizer.cs#L3282-L3282
                if (!iswalpha(lexer->lookahead)) return false;
                goto CONTINUE_CONSUME;
              }
            }
          }
          advance(lexer);
        CONTINUE_CONSUME:;
        }

        // consume is already completed, reduce
        lexer->result_symbol = COMMAND_NAME_NUMBER_OR_UNARY_START;
        lexer->mark_end(lexer);
        return true;
      }

      // consume after ! op
      /**
       * - ! followed by an identifier start becomes a generic command token:
       *      !f    -> Generic<!f>
       *      !_f   -> Generic<!_f>
       *      !True -> Generic<!True>
       *  - ! followed by other characters becomes the Exclaim token. The next character is
       * tokenized independently:
       *      !@    -> Exclaim<!>, Unknown<@>
       *      !@x   -> Exclaim<!>, SplattedVariable<@x>
       *      !1    -> Exclaim<!>, Number<1>
       *      !$x   -> Exclaim<!>, Variable<$x>
       *      !($x) -> Exclaim<!>, parenthesized expression
       */

      // see:
      // https://github.com/PowerShell/PowerShell/blob/dcf67544451425c98580d79a8381e9a07775c86d/src/System.Management.Automation/engine/parser/tokenizer.cs#L4998-L4998
      if (!is_identifier_starter_char(lexer->lookahead)) return false;
      consume_generic_token_chars(lexer);
      lexer->result_symbol = COMMAND_NAME_NUMBER_OR_UNARY_START;
      lexer->mark_end(lexer);
      return true;
  }

SCAN_NUMBER:
  bool is_decimal = false;
  bool is_hex = false;
  bool is_binary = false;

  bool decimal_dot_met = false;
  uint32_t consumed_digits = 0;
  bool is_decimal_int = false;
  bool no_digit_after_dot = false;
  // first scan number without any suffix and multiplier
  // including decimal, hex, and binary
  switch (lexer->lookahead) {
    case '0':
      advance(lexer);
      switch (lexer->lookahead) {
        case 'b':
        case 'B':
          advance(lexer);
          consumed_digits = 0;
          while (!lexer->eof(lexer) && (lexer->lookahead == '0' || lexer->lookahead == '1')) {
            advance(lexer);
            consumed_digits++;
          }
          // a bare 0b is not valid number but a generic token
          if (consumed_digits == 0) {
            while (!lexer->eof(lexer) && is_generic_token_char(lexer->lookahead)) advance(lexer);
            lexer->result_symbol = COMMAND_NAME_NUMBER_OR_UNARY_START;
            lexer->mark_end(lexer);
            return true;
          }
          is_binary = true;
          break;

        case 'x':
        case 'X':
          advance(lexer);
          consumed_digits = 0;
          while (!lexer->eof(lexer) && iswxdigit(lexer->lookahead)) {
            advance(lexer);
            consumed_digits++;
          }
          // a bare 0x is not valid number but a generic token
          if (consumed_digits == 0) {
            while (!lexer->eof(lexer) && is_generic_token_char(lexer->lookahead)) advance(lexer);
            lexer->result_symbol = COMMAND_NAME_NUMBER_OR_UNARY_START;
            lexer->mark_end(lexer);
            return true;
          }
          is_hex = true;
          break;

        default:
          // a bare 0 is valid number, so we don't count here
          // there can have only one dot in the float number
          // the second dot is a member accessor, e.g. 1.1.length
          decimal_dot_met = false;
          while (!lexer->eof(lexer)
                 && (iswdigit(lexer->lookahead) || (!decimal_dot_met && lexer->lookahead == '.'))) {
            if (lexer->lookahead == '.') decimal_dot_met = true;
            advance(lexer);
          }
          is_decimal = true;
          if (!decimal_dot_met) is_decimal_int = true;
      }
      break;

    case '.':
      advance(lexer);
      consumed_digits = 0;
      while (!lexer->eof(lexer) && iswdigit(lexer->lookahead)) {
        advance(lexer);
        consumed_digits++;
      }
      // a bare dot is neither a valid number nor a generic_token this scanner intended to handle
      // it should be handled by other rules
      if (consumed_digits == 0) {
        return false;
      }
      is_decimal = true;
      break;

    // other decimal digits other than '0'
    // there is at least one decimal digit, so no need to count
    default:
      decimal_dot_met = false;
      uint32_t digits_after_dot = 0;
      while (!lexer->eof(lexer)
             && (iswdigit(lexer->lookahead) || (!decimal_dot_met && lexer->lookahead == '.'))) {
        if (decimal_dot_met) digits_after_dot++;
        if (lexer->lookahead == '.') decimal_dot_met = true;
        advance(lexer);
      }
      is_decimal = true;
      if (!decimal_dot_met) is_decimal_int = true;
      // 123.
      if (decimal_dot_met && digits_after_dot == 0) no_digit_after_dot = true;
      break;
  }

  bool exp_met = false;
  switch (lexer->lookahead) {
    case 'e':
    case 'E':
      advance(lexer);

      if (ps_is_dash(lexer->lookahead) || lexer->lookahead == '+') advance(lexer);

      consumed_digits = 0;
      while (!lexer->eof(lexer) && iswdigit(lexer->lookahead)) {
        advance(lexer);
        consumed_digits++;
      }

      if (consumed_digits == 0) {
        while (!lexer->eof(lexer) && is_generic_token_char(lexer->lookahead)) advance(lexer);
        lexer->result_symbol = COMMAND_NAME_NUMBER_OR_UNARY_START;
        lexer->mark_end(lexer);
        return true;
      }
      exp_met = true;
  }

  bool suffix_met = false;
  switch (lexer->lookahead) {
    case 'y':
    case 's':
    case 'l':
    case 'n':
    case 'Y':
    case 'S':
    case 'L':
    case 'N':
      advance(lexer);
      suffix_met = true;
      break;
    case 'u':
    case 'U':
      advance(lexer);
      switch (lexer->lookahead) {
        case 'y':
        case 's':
        case 'l':
        case 'Y':
        case 'S':
        case 'L':
          advance(lexer);
      }
      suffix_met = true;
  }

  // real literal suffix and integer literal suffix can't coexist
  if (!suffix_met) {
    switch (lexer->lookahead) {
      case 'd':
      case 'D':
        advance(lexer);
        suffix_met = true;
    }
  }

  // scan multiplier, multiplier is the last component of number literal
  bool multiplier_met = false;
  switch (lexer->lookahead) {
    case 'k':
    case 'm':
    case 'g':
    case 't':
    case 'p':
    case 'K':
    case 'M':
    case 'G':
    case 'T':
    case 'P':
      advance(lexer);
      if (lexer->lookahead == 'b' || lexer->lookahead == 'B') {
        advance(lexer);
        multiplier_met = true;
      } else {
        while (!lexer->eof(lexer) && is_generic_token_char(lexer->lookahead)) advance(lexer);
        lexer->result_symbol = COMMAND_NAME_NUMBER_OR_UNARY_START;
        lexer->mark_end(lexer);
        return true;
      }
      break;
  }

  // real literals like 123.
  // no suffix at all
  // a 123..length is not a command name nor dot access
  bool is_digits_plus_trailing_dot =
      no_digit_after_dot && !(exp_met || suffix_met || multiplier_met);

  bool allow_dot_access = (!is_decimal_int && !is_digits_plus_trailing_dot)
                          || (is_decimal_int && (exp_met || suffix_met || multiplier_met));

  if (lexer->eof(lexer) || (allow_dot_access && lexer->lookahead == '.')
      || ps_force_start_new_token_after_number(lexer->lookahead, false)
      || ps_force_start_new_token(lexer->lookahead))
    return false;

  while (!lexer->eof(lexer) && is_generic_token_char(lexer->lookahead)) advance(lexer);
  lexer->result_symbol = COMMAND_NAME_NUMBER_OR_UNARY_START;
  lexer->mark_end(lexer);
  return true;
}

static bool scan_command_name_gt_lt_start(
    void* payload, TSLexer* lexer, const bool* valid_symbols, bool* consumed)
{
  if (!valid_symbols[COMMAND_NAME_GT_LT_START]) return false;
  while (!lexer->eof(lexer) && ps_is_whitespace(lexer->lookahead)) skip(lexer);
  if (lexer->lookahead != '<' && lexer->lookahead != '>') return false;

  if (lexer->lookahead == '<') {
    advance(lexer);
    *consumed = true;
    // it's block comment
    if (lexer->lookahead == '#') return false;
  } else if (lexer->lookahead == '>') {
    advance(lexer);
    *consumed = true;
  }

  if (is_generic_token_char(lexer->lookahead) || lexer->lookahead == '$' || lexer->lookahead == '('
      || lexer->lookahead == '-' || lexer->lookahead == '{' || ps_is_whitespace(lexer->lookahead)
      || ps_is_double_quote(lexer->lookahead) || ps_is_single_quote(lexer->lookahead)
      || lexer->eof(lexer) || lexer->lookahead == '\r' || lexer->lookahead == '\n'
      || lexer->lookahead == '#') {
    lexer->result_symbol = COMMAND_NAME_GT_LT_START;
    lexer->mark_end(lexer);
    return true;
  }

  return false;
}

static bool scan_method_parameter_equal(void* payload, TSLexer* lexer, const bool* valid_symbols)
{
  if (!valid_symbols[METHOD_PARAMETER_EQUAL]) return false;

  while (!lexer->eof(lexer) && ps_is_whitespace(lexer->lookahead)) skip(lexer);

SKIP:
  // NOTE: might have comment in between, same problem as scan_label
  if (lexer->lookahead == '\r') {
    skip(lexer);
    if (lexer->lookahead == '\n') skip(lexer);
  } else if (lexer->lookahead == '\n') {
    skip(lexer);
  }

  while (!lexer->eof(lexer) && ps_is_whitespace(lexer->lookahead)) skip(lexer);

  // if we skipped a new line and then skip spaces again
  // it still reach a new line, that means it's a blank line
  // repeat the skip until it find a non-empty line
  if (lexer->lookahead == '\r' || lexer->lookahead == '\n') goto SKIP;

  // we expect the next visible char after where this scanner begin
  // is a = sign
  if (lexer->lookahead != '=') return false;

  advance(lexer);
  lexer->result_symbol = METHOD_PARAMETER_EQUAL;
  lexer->mark_end(lexer);
  return true;
}

static inline bool is_command_parameter_char(int32_t ch)
{
  if (ps_is_whitespace(ch) || ps_is_double_quote(ch) || ps_is_single_quote(ch)) return false;

  switch (ch) {
    case '^':
    case '{':
    case '}':
    case '(':
    case ')':
    case '|':
    case '&':
    case '.':
    case '[':
    case ':':
    case '\r':
    case '\n':
      return false;
    default:
      return true;
  }
}

static inline bool skip_backtick_line_continuation(TSLexer* lexer)
{
  bool skipped = false;
  if (lexer->lookahead == '\u0060') {
    skip(lexer);
    if (lexer->lookahead == '\r') {
      skip(lexer);
      if (lexer->lookahead == '\n') {
        skip(lexer);
      }
      skipped = true;
    } else if (lexer->lookahead == '\n') {
      skip(lexer);
      skipped = true;
    }
  }

  return skipped;
}

static bool scan_command_parameter(
    void* payload, TSLexer* lexer, const bool* valid_symbols, bool* consumed)
{
  *consumed = false;
  if (!valid_symbols[COMMAND_PARAMETER]) return false;

  while (!lexer->eof(lexer) && ps_is_whitespace(lexer->lookahead)) skip(lexer);
  // NOTE: need to skip backtick continuation
  // otherwise a continued command parameter is parsed as argument field
  if (skip_backtick_line_continuation(lexer)) {
    while (!lexer->eof(lexer) && ps_is_whitespace(lexer->lookahead)) skip(lexer);
  }

  if (!ps_is_dash(lexer->lookahead)) return false;
  advance(lexer);
  *consumed = true;

  // the first char of command parameter name share same set with variable name
  if (!is_variable_name_char(lexer->lookahead)) return false;
  advance(lexer);

  while (!lexer->eof(lexer) && is_command_parameter_char(lexer->lookahead)) advance(lexer);

  // if next char is whitespace or : (-verbose:$false)
  // the parameter name should reduce
  if (lexer->eof(lexer) || ps_is_whitespace(lexer->lookahead) || lexer->lookahead == ':'
      || lexer->lookahead == '\r' || lexer->lookahead == '\n') {
    lexer->result_symbol = COMMAND_PARAMETER;
    lexer->mark_end(lexer);
    return true;
  }

  // otherwise should be an concatenation or something else to be handled by other rules
  return false;
}

static bool scan_immediate_left_curly_brace_zero_width(
    void* payload, TSLexer* lexer, const bool* valid_symbols)
{
  if (!valid_symbols[IMMEDIATE_LEFT_CURLY_BRACE]) return false;
  if (lexer->lookahead != '{') return false;

  lexer->result_symbol = IMMEDIATE_LEFT_CURLY_BRACE;
  return true;
}

bool tree_sitter_powershell_external_scanner_scan(
    void* payload, TSLexer* lexer, const bool* valid_symbols)
{
  // this can run before everything since it only peeks next char
  if (scan_immediate_left_curly_brace_zero_width(payload, lexer, valid_symbols)) return true;

  // NOTE: intentionally scanned before CONCAT
  // because command argument concatenation
  // can start with a variable, the dot can be consumed as generic token
  // making echo $foo.bar a concatenation of variable + generic_token
  if (valid_symbols[DOT_MEMBER_ACCESSOR] && lexer->lookahead == '.') {
    advance(lexer);

    // if it's .. then it's not a member access
    // can be a range operator
    if (lexer->lookahead == '.') return false;

    lexer->result_symbol = DOT_MEMBER_ACCESSOR;
    lexer->mark_end(lexer);
    return true;
  }
  // same reason as DOT_MEMBER_ACCESSOR
  if (valid_symbols[ELEMENT_ACCESSOR_LEFT_BRACKET] && lexer->lookahead == '[') {
    advance(lexer);
    lexer->result_symbol = ELEMENT_ACCESSOR_LEFT_BRACKET;
    lexer->mark_end(lexer);

    // we need to peek to determine whether it's a element access or potential type argument list
    // there might contain nesting brackets
    int depth = 1;
    while (!lexer->eof(lexer) && depth > 0) {
      if (lexer->lookahead == '[') depth++;
      if (lexer->lookahead == ']') depth--;
      if (depth > 0) advance(lexer);
    }
    if (depth == 0) {
      advance(lexer);  // consume closing ]
      // if it has a ( after closing ]
      // we don't consider it a element access but a potential invocation_expression
      // e.g. [array]::empty[string]()
      // NOTE: however this presumes expression mode
      // so it might still cause problem in command mode
      if (lexer->lookahead == '(') return false;
    }

    return true;
  }

  if (valid_symbols[CONDITIONAL_ACCESS_QUESTION_MARK] && !valid_symbols[COMMAND_PARAMETER]
      && lexer->lookahead == '?') {
    advance(lexer);
    lexer->mark_end(lexer);

    if (lexer->lookahead == '.' || lexer->lookahead == '[') {
      lexer->result_symbol = CONDITIONAL_ACCESS_QUESTION_MARK;
      return true;
    }
    return false;
  }

  // CONCAT describes adjacency and must win over tokens that consume the same
  // first character, such as `${` in command-name concatenation.
  if (valid_symbols[CONCAT] && scan_concat(payload, lexer, valid_symbols)) {
    return true;
  }

  // only used in simple_variable rule after $
  // so it's fine to fall through
  if (scan_simple_variable_special(payload, lexer, valid_symbols)) return true;

  if (valid_symbols[COMMAND_PARAMETER]) {
    bool consumed = false;
    if (scan_command_parameter(payload, lexer, valid_symbols, &consumed)) return true;
    if (consumed) return false;
  }

  if (valid_symbols[COMMAND_NAME_NUMBER_OR_UNARY_START]) {
    bool consumed = false;
    if (scan_command_name_number_or_unary_start(payload, lexer, valid_symbols, &consumed))
      return true;
    if (consumed) return false;
  }
  if (valid_symbols[COMMAND_NAME_GT_LT_START]) {
    bool consumed = false;
    if (scan_command_name_gt_lt_start(payload, lexer, valid_symbols, &consumed)) return true;
    if (consumed) return false;
  }

  if (valid_symbols[LABEL] && scan_label(payload, lexer, valid_symbols)) return true;

  // the two both consume $, should be in same branch
  if ((valid_symbols[BARE_DOLLAR_ARGUMENT] || valid_symbols[BARE_DOLLAR_STRING_CONTENT]
          || valid_symbols[DOLLAR_LBRACE_ADJACENT])
      && lexer->lookahead == '$') {
    // Consume '$' once and share it with the specialized scanners.
    advance(lexer);

    if (valid_symbols[DOLLAR_LBRACE_ADJACENT] && lexer->lookahead == '{')
      // fail fast as it can consume further
      return scan_dollar_left_brace_adjacent(payload, lexer, valid_symbols);

    if (valid_symbols[BARE_DOLLAR_ARGUMENT])
      return scan_bare_dollar_argument(payload, lexer, valid_symbols);

    if (valid_symbols[BARE_DOLLAR_STRING_CONTENT])
      return scan_bare_dollar_string_content(payload, lexer, valid_symbols);

    return false;
  }

  if ((valid_symbols[SIMPLE_VARIABLE_SCOPE] || valid_symbols[SIMPLE_VARIABLE_NAMESPACE])
      && scan_variable_qualifier(payload, lexer, valid_symbols, true))
    return true;

  if ((valid_symbols[BRACED_VARIABLE_SCOPE] || valid_symbols[BRACED_VARIABLE_NAMESPACE])
      && scan_variable_qualifier(payload, lexer, valid_symbols, false))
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

  if (valid_symbols[METHOD_PARAMETER_EQUAL])
    return scan_method_parameter_equal(payload, lexer, valid_symbols);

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
