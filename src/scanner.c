#include <ctype.h>
#include <stdbool.h>
#include <wctype.h>

#include "tree_sitter/parser.h"

enum TokenType {
  DOLLAR_LBRACE_ADJACENT,
};

static inline void skip(TSLexer* lexer) {
  lexer->advance(lexer, true);
}

static inline void advance(TSLexer* lexer) {
  lexer->advance(lexer, false);
}

static bool scan_dollar_left_brace_adjacent(
    void* payload, TSLexer* lexer, const bool* valid_symbols) {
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
    void* payload, TSLexer* lexer, const bool* valid_symbols) {
  if (valid_symbols[DOLLAR_LBRACE_ADJACENT])
    return scan_dollar_left_brace_adjacent(payload, lexer, valid_symbols);

  return false;
}

void* tree_sitter_powershell_external_scanner_create() {
  return NULL;
}

void tree_sitter_powershell_external_scanner_destroy(void* payload) {}

unsigned tree_sitter_powershell_external_scanner_serialize(void* payload, char* buffer) {
  return 0;
}

void tree_sitter_powershell_external_scanner_deserialize(
    void* payload, const char* buffer, unsigned length) {}
