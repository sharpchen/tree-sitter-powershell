#include "tree_sitter/parser.h"

#ifndef TREE_SITTER_POWERSHELL_GENERIC_TOKEN_CHARS_H_
#define TREE_SITTER_POWERSHELL_GENERIC_TOKEN_CHARS_H_

static const TSCharacterRange GENERIC_TOKEN_CHARACTER_SET[] = {
    {0, 0x08},
    {0x0e, 0x1f},
    {'!', '!'},
    {'#', '#'},
    {'%', '%'},
    {'*', '+'},
    {'-', ':'},
    {'<', '_'},
    {'a', 'z'},
    {'~', 0x9f},
    {0xa1, 0x17e},
    {0x180, 0x167f},
    {0x1681, 0x1fff},
    {0x200b, 0x2017},
    {0x201f, 0x2027},
    {0x202a, 0x202e},
    {0x2030, 0x205e},
    {0x2060, 0x2129},
    {0x212b, 0x2fff},
    {0x3001, 0x10ffff},
};

static inline bool is_generic_token_char(int32_t ch)
{
  return set_contains(GENERIC_TOKEN_CHARACTER_SET,
      sizeof(GENERIC_TOKEN_CHARACTER_SET) / sizeof(GENERIC_TOKEN_CHARACTER_SET[0]), ch);
}

static inline size_t consume_generic_token_chars(TSLexer* lexer)
{
  size_t count = 0;

  while (!lexer->eof(lexer) && is_generic_token_char(lexer->lookahead)) {
    lexer->advance(lexer, false);
    count++;
  }

  return count;
}

static inline size_t consume_generic_token_chars_to_buf(TSLexer* lexer, char* buf, size_t max)
{
  size_t count = 0;

  while (!lexer->eof(lexer) && is_generic_token_char(lexer->lookahead)) {
    if (count < max) {
      buf[count] = (char)lexer->lookahead;
    }
    lexer->advance(lexer, false);
    count++;
  }

  return count;
}

static inline size_t skip_generic_token_chars(TSLexer* lexer)
{
  size_t count = 0;

  while (!lexer->eof(lexer) && is_generic_token_char(lexer->lookahead)) {
    lexer->advance(lexer, true);
    count++;
  }

  return count;
}

#endif
