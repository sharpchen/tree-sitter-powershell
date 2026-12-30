/**
 * @file Powershell grammar for tree-sitter
 * @author sharpchen <rui.chen.sharp@gmail.com>
 * @license MIT
 */

// oxlint-disable no-unused-vars

/// <reference types="tree-sitter-cli/dsl" />
// @ts-check

// NOTE: variable name convention
// _U: the pattern string requires 'u' flag
// _SET: the pattern string is a standalone character class
// _RE: it's a RegExp, variable without _RE suffix is a pattern string

// see: https://learn.microsoft.com/en-us/powershell/scripting/lang-spec/chapter-15?view=powershell-7.6#b110-simple-names
// for bare tokens like unquoted strings
const SIMPLE_NAME_FIRST_CHAR_U_SET = String.raw`[\p{L}_]`;
const SIMPLE_NAME_PATTERN_U_RE = new RegExp(
  `${SIMPLE_NAME_FIRST_CHAR_U_SET}[\\p{L}\\p{Nd}_]*`,
  'u',
);

const VARIABLE_NAME_CHAR_U = String.raw`\p{L}\p{Nd}_?`;
const VARIABLE_NAME_U_RE = /[\p{L}\p{Nd}_?]+/u;

const MULTIPLIER_SUFFIXES = ['kb', 'mb', 'gb', 'tb', 'pb'];
const INTEGER_LITERAL_SUFFIXES = ['y', 's', 'l', 'n', 'u', 'uy', 'us', 'ul'];

const DOUBLE_QUOTES = ['"', '\u201C', '\u201D', '\u201E'];
const DOUBLE_QUOTE_SET_RE = new RegExp(`[${DOUBLE_QUOTES.join('')}]`);

const SINGLE_QUOTES = ["'", '\u2018', '\u2019', '\u201A', '\u201B'];
const SINGLE_QUOTE_SET_RE = new RegExp(`[${SINGLE_QUOTES.join('')}]`);

const DASHES = ['-', '\u2013', '\u2014', '\u2015'];

// see: https://learn.microsoft.com/en-us/powershell/scripting/lang-spec/chapter-15?view=powershell-7.6#b13-white-space
const WHITESPACE_U = String.raw`\p{Zs}\p{Zl}\p{Zp}\u0009\u000B\u000C`;
const WHITESPACE_U_SET_RE = new RegExp(`[${WHITESPACE_U}]`, 'u');

const NEW_LINE = /(\r?\n|\r)/;

// see: generic-token-char
const GENERIC_TOKEN_CHAR_EXCLUDED_U = `{}();,|&$\u0060${DOUBLE_QUOTES.join('')}${SINGLE_QUOTES.join('')}${WHITESPACE_U}\r\n`;
const GENERIC_TOKEN_CHAR_U_SET_RE = new RegExp(
  `[^${GENERIC_TOKEN_CHAR_EXCLUDED_U}]`,
  'u',
);

// dedicatedly exclude > from being starter char
// because it's interpreted as redirection immediately
// excluded < for the same reason
//
// excluded # because it's interpreted as comment immediately
// excluded @ since argument can't start with it, echo @ is a parse error
const COMMAND_ARGUMENT_GENERIC_TOKEN_STARTER_CHAR_U_SET = new RegExp(
  `[^${GENERIC_TOKEN_CHAR_EXCLUDED_U}>#@<]`,
  'u',
);

// this additionally excludes #, @ and [, which differs from official spec.
// Digit-leading command names are handled by the external scanner.
// $ is handled separately by make_argument_generic_token, because not every
// $-prefixed word is a command name (e.g. $foo is a variable).
// excluded +, dash and ! as they're handled by scanner
// excluded dot(.) as it's handled by the same scanner for digit start
// excluded < and > as they might be command name depending on next char
const COMMAND_TOKEN_NON_DIGIT_STARTER_CHAR_U_SET_RE = new RegExp(
  `[^0-9.#@!+<>${DASHES.map(d => (d === '-' ? '\\-' : d)).join('')}\\[${GENERIC_TOKEN_CHAR_EXCLUDED_U}]`,
  'u',
);

// when token starts with $ but not a valid variable
// it's interpreted as generic_token
const VARIABLE_LIKE_GENERIC_TOKEN_RE = new RegExp(
  `\\$[^${VARIABLE_NAME_CHAR_U}${GENERIC_TOKEN_CHAR_EXCLUDED_U}$^({]+`,
  'u',
);

/**
 * helper method to construct a shared pattern of generic_token for command arguments
 * @param {Record<string, SymbolRule<string>>} $
 * @param {{allow_bare_dollar?: boolean, is_start: boolean}} opts
 * @returns {AliasRule}
 */
function make_argument_generic_token($, opts) {
  const default_opts = { allow_bare_dollar: true };
  opts = { ...default_opts, ...opts };

  const starter = opts.is_start
    ? COMMAND_ARGUMENT_GENERIC_TOKEN_STARTER_CHAR_U_SET.source
    : GENERIC_TOKEN_CHAR_U_SET_RE.source;

  return alias(
    choice(
      // no $ allowed, otherwise $foo in `echo $foo$bar` is not parsed as variable
      new RegExp(`${starter}${GENERIC_TOKEN_CHAR_U_SET_RE.source}*`, 'u'),
      VARIABLE_LIKE_GENERIC_TOKEN_RE,
      // standalone $ is only valid where no variable branch competes
      ...(opts.allow_bare_dollar ? [$._bare_dollar_argument_extern] : []),
    ),
    $.generic_token,
  );
}

/**
 * generic_token form valid at the start of a command name
 * @param {Record<string, SymbolRule<string>>} $
 * @returns {AliasRule}
 */
function make_command_name_generic_token($) {
  return alias(
    choice(
      // NOTE: DON'T MOVE THIS REGEX RULE
      // because a charset generation to generic_token_chars.h relies on this position
      // to get the generated char set variable name in parser.c
      // although the name can be volatile on different ts versions
      // it should be stable enough for a same version
      token(
        new RegExp(
          `${COMMAND_TOKEN_NON_DIGIT_STARTER_CHAR_U_SET_RE.source}${GENERIC_TOKEN_CHAR_U_SET_RE.source}*`,
          'u',
        ),
      ),
      VARIABLE_LIKE_GENERIC_TOKEN_RE,
      $._bare_dollar_argument_extern,
      $._command_name_number_start,
      $._gt_lt_command_name_start,
    ),
    $.generic_token,
  );
}

// oxfmt-ignore
/** @type {string[]} */
const STRING_CASE_AWARED_BINARY_OPERATORS = [
  '-split', '-eq', '-ne', '-gt',
  '-ge', '-lt', '-le', '-like',
  '-notlike', '-match', '-notmatch', '-in',
  '-notin', '-contains', '-notcontains', '-replace',
].reduce((acc, op) => {
  const op_name = op.substring(1);
  // @ts-ignore
  acc.push(op, `-i${op_name}`, `-c${op_name}`);
  return acc;
}, []);

// see: https://learn.microsoft.com/en-us/powershell/module/microsoft.powershell.core/about/about_operator_precedence?view=powershell-7.6#long-description
// see: https://github.com/PowerShell/PowerShell/blob/b58ff3b8eae8d8a2ea25f510535dc3ce86589bb9/src/System.Management.Automation/engine/parser/token.cs#L608-L652
const PREC = {
  INC_DEC_POSTFIX: 18, // $foo++ $bar--
  MEMBER_ACCESS: 18, // . :: .? ?[]
  INVOCATION: 18,
  CAST: 17,
  UNARY: 17,
  COMMA_BINARY: 16, // binary comma operator 1,2,3
  RANGE_OPERATOR: 12, // ..
  FORMAT_OPERATOR: 11, // $fmt -f $args
  MULTIPLICATIVE_BINARY: 10, // * / %
  ADDITIVE_BINARY: 9, // + -

  COALESCING_BINARY: 8, // a ?? b
  COMPARISON: 7, // -eq, -like etc.

  BITWISE_BINARY: 6, // -band -bor -bxor etc.
  LOGICAL_BINARY: 5, // -and -or -xor

  TERNARY: 4, // a ? b : c
  REDIRECT: 3,
  PIPE: 2, // foo | bar
  PIPELINE_CHAIN: 1, // && ||
  ASSIGNMENT: 0,
};

export default grammar({
  name: 'powershell',

  // see: https://learn.microsoft.com/en-us/powershell/scripting/lang-spec/chapter-15?view=powershell-7.6#b13-white-space
  extras: $ => [
    WHITESPACE_U_SET_RE,
    /\u0060\r?\n/,
    $.line_comment,
    $.block_comment,
    // intentionally consume one or more whitespace
    // otherwise it might compete with _escaped_whitespace
    new RegExp(`\u0060${WHITESPACE_U_SET_RE.source}+`, 'u'),
  ],

  externals: $ => [
    $._dollar_left_brace_adjacent_extern,
    $._simple_variable_special_extern,
    $._simple_variable_namespace_extern,
    $._simple_variable_scope_extern,
    $._braced_variable_namespace_extern,
    $._braced_variable_scope_extern,
    $._concat,
    $._bare_dollar_argument_extern,
    $.label,
    $._leading_pipe_continuation,
    $.redirection_descriptor,
    $._command_name_number_start,
    $._method_parameter_equal,
    $._command_parameter_extern,
    $._immediate_left_curly_brace_zw_extern,
    $._dot_member_accessor_extern,
    $._element_accessor_left_bracket_extern,
    $._gt_lt_command_name_start,
    $._bare_dollar_string_content_extern,
    $._conditional_access_question_mark_extern,
  ],

  conflicts: $ => [
    [$._type_identifier, $.qualified_type_identifier],
    [$.qualified_type_identifier],
    [$.if_expression],
    [$.try_expression],
    [$.base_type_list],
    [$.attribute_list, $.attributed_expression],
    [$._class_member_annotation_list, $._constructor_annotation_list],
    [$.parameter_list],
  ],

  supertypes: $ => [$.expression, $.literal, $.variable],

  inline: $ => [
    $._terminator,
    $._string_literal,
    $._indexable_expr,
    $._member_access_base,
    $._command_like_expr,
  ],

  rules: {
    // invalid: $foo $bar
    // valid: $foo; $bar
    // valid: $foo\n $bar
    source_file: $ =>
      seq(
        optional(
          seq(
            repeat($._terminator),
            sep1($.using_directive, repeat($._terminator)),
          ),
        ),
        choice(
          repeat($._terminator),
          seq(repeat($._terminator), $._script_block_content),
        ),
      ),

    // new line is not extra in pwsh
    // see: https://learn.microsoft.com/en-us/powershell/scripting/lang-spec/chapter-15?view=powershell-7.6#b11-line-terminators
    _terminator: _ => choice(NEW_LINE, ';'),

    literal: $ => choice($.integer_literal, $.real_literal, $._string_literal),

    _access_expr: $ =>
      choice(
        $.member_access_expression,
        $.element_access_expression,
        $.conditional_access_expression,
      ),

    _primary_expression: $ =>
      choice(
        $._value,
        $._access_expr,
        $.invocation_expression,
        $.postfix_unary_expression,
      ),

    // member_access_expression in command argument context
    _value_except_number_and_type: $ =>
      choice(
        $.parenthesized_expression,
        $.sub_expression,
        $.array_expression,
        $.hashtable_literal,
        $.expandable_string,
        $.expandable_here_string,
        $.verbatim_string,
        $.verbatim_here_string,
        $.variable,
        $.scriptblock_literal,
      ),

    // member_access_expression in normal context
    _value_except_number: $ =>
      choice($._value_except_number_and_type, $.type_literal),

    // expressions evaluates to a value without operators
    // NOTE: this doesn't include array_literal, even though binary comma is not a operator
    _value: $ =>
      choice($._value_except_number, $.integer_literal, $.real_literal),

    _not_statement_expr_except_assignment: $ =>
      choice(
        $._primary_expression,

        $.binary_expression,
        $.prefix_unary_expression,

        $.cast_expression,
        $.attributed_expression,

        $.conditional_expression,

        $.array_literal,
      ),

    // expressions that are not a statement
    // things like parenthesized_expression can't contain statement expressions
    // hence this helper rule is needed
    _not_statement_expr: $ =>
      choice($.assignment_expression, $._not_statement_expr_except_assignment),

    // anything can appear in a condition of statements and parenthesized_expression
    // e.g. if(_pipeline) {}
    _pipeline: $ => choice($._not_statement_expr, $._command_like_expr),

    expression: $ =>
      choice(
        $._not_statement_expr,
        $._statement_like_expr,
        $._command_like_expr,
      ),

    _control_flow_statement: $ =>
      choice(
        $.break_statement,
        $.continue_statement,
        $.exit_statement,
        $.throw_statement,
        $.return_statement,
      ),

    _statement_like_expr: $ =>
      choice(
        $.if_expression,
        $.for_expression,
        $.foreach_expression,
        $.while_expression,
        $.do_expression,
        $.switch_expression,
        $.try_expression,
        $.labeled_expression,

        $.data_expression,
      ),

    _script_element_with_block: $ =>
      choice(
        $._statement_like_expr,
        $.trap_statement,

        $.function_declaration,
        $.enum_declaration,
        $.class_declaration,
      ),

    _command_like_expr: $ =>
      choice(
        $.command,
        $.pipeline,
        $.redirected_expression,
        $.chain,
        $.background_expression,
      ),

    _script_element_without_block: $ =>
      choice(
        $._not_statement_expr,
        $._command_like_expr,
        $._control_flow_statement,
      ),

    // NOTE: recursive rule must not be hidden otherwise nodes are flattened.
    // A.B.C
    // for using namespace or type identifier
    dot_qualified_path: $ =>
      seq(
        field('qualifier', choice($.identifier, $.dot_qualified_path)),
        '.',
        field('name', $.identifier),
      ),

    /**
     * Number Literals
     */

    // this is special because it's the only kind of integer can't have
    // dot access in normal context
    // so we need to separated it here
    _special_integer: _ => token(/[0-9]+/),

    _special_integer_with_suffix: _ => {
      const suffix = INTEGER_LITERAL_SUFFIXES.map(insensitive);
      const multiplier = MULTIPLIER_SUFFIXES.map(insensitive);
      const digits = /[0-9]+/;

      return token(
        choice(
          seq(digits, choice(...suffix)),
          seq(digits, choice(...multiplier)),
          seq(digits, choice(...suffix), choice(...multiplier)),
        ),
      );
    },

    _integer_literal_except_special: $ => {
      const suffix = INTEGER_LITERAL_SUFFIXES.map(insensitive);
      const multiplier = MULTIPLIER_SUFFIXES.map(insensitive);
      const exponent = new RegExp(`[eE][+${DASHES.join('')}]?[0-9]+`);
      const digits = /[0-9]+/;

      const binary_and_hex = token(
        seq(
          choice(/0[xX][0-9a-fA-F]+/, /0[bB][01]+/),
          // number type suffix and be combined with multiplier suffix, e.g. 1ukb
          optional(choice(...suffix)),
          optional(choice(...multiplier)),
        ),
      );

      const integer_with_float_start = token(
        choice(
          seq(
            // .123L, 0.123e3ukb are also valid integers
            seq(optional(digits), '.', digits),
            optional(exponent),
            choice(...suffix),
            optional(choice(...multiplier)),
          ),
          // 1.e3umb
          seq(
            digits,
            '.',
            optional(exponent),
            choice(...suffix),
            optional(choice(...multiplier)),
          ),
          // 1e3u, suffix is required, otherwise not a integer
          seq(
            digits,
            exponent,
            choice(...suffix),
            optional(choice(...multiplier)),
          ),
        ),
      );

      return choice(
        binary_and_hex,
        integer_with_float_start,
        $._special_integer_with_suffix,
      );
    },

    integer_literal: $ => {
      return choice($._integer_literal_except_special, $._special_integer);
    },

    _special_float_with_suffix: _ => {
      const suffix = /[dD]/;
      const exponent = new RegExp(`[eE][+${DASHES.join('')}]?[0-9]+`);
      const digits = /[0-9]+/;
      const multiplier = MULTIPLIER_SUFFIXES.map(insensitive);

      return token(
        choice(
          seq(digits, '.', exponent),
          seq(digits, '.', optional(exponent), suffix),
          seq(digits, '.', optional(exponent), choice(...multiplier)),
          seq(digits, '.', optional(exponent), suffix, choice(...multiplier)),
        ),
      );
    },

    _real_literal_except_special: $ => {
      const suffix = /[dD]/;
      const exponent = new RegExp(`[eE][+${DASHES.join('')}]?[0-9]+`);
      const digits = /[0-9]+/;
      const multiplier = MULTIPLIER_SUFFIXES.map(insensitive);

      const float = token(
        seq(
          choice(
            // without dot, suffix makes it a float
            seq(digits, suffix), // 1d
            seq(
              digits,
              exponent, // without dot, exponent makes it a float
              optional(suffix),
            ), // 1e3 1e3kb 1e3dkb
            seq(
              optional(digits), // 0 can be elided
              '.',
              digits,
              optional(exponent),
              optional(suffix),
            ), // .123e2d 1.2e+3d 1.2e-3kb
          ),
          optional(choice(...multiplier)),
        ),
      );

      return choice($._special_float_with_suffix, float);
    },

    real_literal: $ => {
      return choice(
        $._real_literal_except_special,
        // NOTE: don't make this token(seq(digits, '.')). That token would
        // greedily consume the first dot of `..`, turning `1..2` into `1.` +
        // `.` + `2` instead of `1` + `..` + `2`. Keeping the integer and dot
        // separate lets the lexer choose `..` when present; prec.right only
        // resolves the remaining single-dot ambiguity, e.g. `$a.1.`.
        prec.right(1, seq($._special_integer, token.immediate('.'))),
      );
    },

    /**
     * Variable
     */

    variable: $ => choice($.simple_variable, $.braced_variable),

    // general escaped except whitespace because escaped whitespace is contextual
    escaped_character: _ =>
      choice(
        // every char(except ws) can be escaped in pwsh, silently fails when invalid with original character
        token(new RegExp(`\u0060[^${WHITESPACE_U}\r\n]`, 'u')),
        seq('\u0060u{', /[0-9a-fA-F]{1,6}/, '}'),
      ),

    // contextual escape
    // escaped whitespace can either be in middle of concatenation,
    // or ends a concatenation, that is it can't start a concatenation.
    // it's also available in expandable strings,
    // so this rule should only be used in _command_argument_concatenation or strings.
    // any escaped whitespace outside expandable string and generic_token is considered EXTRA.
    // example:
    // echo ` foo | measure -char # 3
    // echo foo` bar | measure -char # 7
    // echo foo` | measure -char # 4
    _escaped_whitespace: _ =>
      // prec against extra escaped whitespace
      token(prec(1, new RegExp(`\u0060${WHITESPACE_U_SET_RE.source}`, 'u'))),

    // NOTE: ${ foo:bar } is in fact not a namespace-qualified variable
    // the qualified variable name must be adjacent between ${ and }
    _left_brace_adjacent_variable_expr: $ =>
      seq(
        alias(
          $._dollar_left_brace_adjacent_extern, // adjacent ${
          '${',
        ),
        seq(
          optional(
            choice(
              field(
                'scope',
                alias($._braced_variable_scope_extern, $.variable_scope),
              ),
              // any variable namespace e.g. env:, function:
              field(
                'namespace',
                alias(
                  $._braced_variable_namespace_extern,
                  $.variable_namespace,
                ),
              ),
            ),
          ),
          field(
            'name',
            alias(
              repeat1(choice(/[^}\u0060]/, $.escaped_character)),
              $.variable_name,
            ),
          ),
        ),
        '}',
      ),

    attributed_expression: $ => {
      return prec.left(
        seq(
          $.attribute,
          repeat(NEW_LINE),
          choice(
            $.variable,
            alias($._cast_variable_expr, $.cast_expression),
            $.attributed_expression,
          ),
        ),
      );
    },

    braced_variable: $ =>
      choice(
        $._left_brace_adjacent_variable_expr,
        seq(
          '${',
          field(
            'name',
            alias(
              repeat1(choice(/[^}\u0060]/, $.escaped_character)),
              $.variable_name,
            ),
          ),
          '}',
        ),
      ),

    // TODO: if the token starts with $foo: then it must be interpreted as variable otherwise a error
    // e.g. echo $foo: bar is an error, even in command mode
    simple_variable: $ => {
      const special = field(
        'name',
        alias($._simple_variable_special_extern, $.variable_name),
      );

      const normal = seq(
        optional(
          choice(
            field(
              'scope',
              alias($._simple_variable_scope_extern, $.variable_scope),
            ),
            field(
              'namespace',
              alias($._simple_variable_namespace_extern, $.variable_namespace),
            ),
          ),
        ),
        field(
          'name',
          alias(token.immediate(VARIABLE_NAME_U_RE), $.variable_name),
        ),
      );

      return seq('$', choice(special, normal));
    },

    splatted_variable: $ => {
      const special = field(
        'name',
        alias($._simple_variable_special_extern, $.variable_name),
      );

      const normal = seq(
        optional(
          choice(
            field(
              'scope',
              alias($._simple_variable_scope_extern, $.variable_scope),
            ),
            field(
              'namespace',
              alias($._simple_variable_namespace_extern, $.variable_namespace),
            ),
          ),
        ),
        field(
          'name',
          alias(token.immediate(VARIABLE_NAME_U_RE), $.variable_name),
        ),
      );

      return seq('@', choice(special, normal));
    },

    /**
     * String
     */

    _string_literal: $ =>
      choice(
        $.expandable_string,
        $.expandable_here_string,
        $.verbatim_string,
        $.verbatim_here_string,
      ),

    // FIXME: escaped character might consumed leading whitespace if starts with new line
    // e.g. "  `f   ",  range of `f includes the leading whitespace
    // it's fine if any non-whitespace is before the escaped_character
    // e.g. " b `f   "
    // expandable_here_string has same problem
    expandable_string: $ => {
      const quote = alias(DOUBLE_QUOTE_SET_RE, '"');

      return seq(
        quote,
        repeat(
          choice(
            new RegExp(`[^$\u0060${DOUBLE_QUOTES.join('')}]+`),
            $._bare_dollar_string_content_extern,
            $.variable,
            $.escaped_character,
            alias($._escaped_whitespace, $.escaped_character),
            prec(1, $.sub_expression),
            alias(
              token(
                new RegExp(
                  `[${DOUBLE_QUOTES.join('')}][${DOUBLE_QUOTES.join('')}]`,
                ),
              ),
              $.escaped_character,
            ), // escaped "
          ),
        ),
        quote,
      );
    },

    // NOTE: can't use alias to visualize "@(the closing quote)
    // because somehow alias + immediate breaks current behaviour???
    // don't touch unless you're bored
    expandable_here_string: $ =>
      seq(
        new RegExp(`@[${DOUBLE_QUOTES.join('')}]`),
        NEW_LINE,
        choice(
          seq(
            repeat(
              choice(
                /[^$\r\n\u0060]+/,
                new RegExp(`\\$${NEW_LINE.source}[^${DOUBLE_QUOTES.join('')}]`),
                new RegExp(
                  `\\$${NEW_LINE.source}[${DOUBLE_QUOTES.join('')}][^@]`,
                ),
                new RegExp(
                  `${NEW_LINE.source}[^${DOUBLE_QUOTES.join('')}\r\n]`,
                ),
                prec(-10, NEW_LINE),
                new RegExp(`${NEW_LINE.source}[${DOUBLE_QUOTES.join('')}][^@]`),
                $._bare_dollar_string_content_extern,
                $.variable,
                $.escaped_character,
                alias($._escaped_whitespace, $.escaped_character),
                prec(1, $.sub_expression),
              ),
            ),
            token.immediate(
              new RegExp(`${NEW_LINE.source}[${DOUBLE_QUOTES.join('')}]@`),
            ),
          ),
          // when content is empty,
          // the opening mark and closing mark share a same new line
          // hence don't consume new line here
          token.immediate(new RegExp(`[${DOUBLE_QUOTES.join('')}]@`)),
        ),
      ),

    verbatim_string: $ => {
      const quote = alias(SINGLE_QUOTE_SET_RE, "'");

      return seq(
        quote,
        repeat(
          choice(
            new RegExp(`[^${SINGLE_QUOTES.join('')}]+`),
            alias(
              token(
                new RegExp(
                  `[${SINGLE_QUOTES.join('')}][${SINGLE_QUOTES.join('')}]`,
                ),
              ),
              $.escaped_character,
            ), // escaped '
          ),
        ),
        quote,
      );
    },

    // NOTE: can't use alias to visualize '@(the closing quote)
    // because somehow alias + immediate breaks current behaviour???
    // don't touch unless you're bored
    verbatim_here_string: _ =>
      seq(
        new RegExp(`@[${SINGLE_QUOTES.join('')}]`),
        NEW_LINE,
        choice(
          seq(
            repeat(
              choice(
                /[^\r\n]+/,
                new RegExp(
                  `${NEW_LINE.source}[^${SINGLE_QUOTES.join('')}\r\n]`,
                ),
                new RegExp(`${NEW_LINE.source}[${SINGLE_QUOTES.join('')}][^@]`),
                prec(-10, NEW_LINE),
              ),
            ),
            token.immediate(
              new RegExp(`${NEW_LINE.source}[${SINGLE_QUOTES.join('')}]@`),
            ),
          ),
          // when content is empty,
          // the opening mark and closing mark share same new line
          // hence don't consume new line here
          token.immediate(new RegExp(`[${SINGLE_QUOTES.join('')}]@`)),
        ),
      ),

    /**
     * Expressions
     */

    // TODO: ([string]$foo, $bar) = 1,2 is also valid
    // HENCE a list of lvalue is valid lvalue
    // (([string]$foo, $bar)) = 1,2 is also valid, so it should be a
    // parenthesized_expression of location_value, recursively

    // expressions can only appear on left side of assignment operator
    _lhs_lvalue_expr: $ =>
      choice(
        $.variable,
        $.member_access_expression,
        $.element_access_expression,
        $.cast_expression,
        $.attributed_expression,
        $.invocation_expression,
      ),

    // $a, $b = ...
    _lvalue_list: $ =>
      prec.left(
        PREC.COMMA_BINARY,
        seq(
          $._lhs_lvalue_expr,
          repeat1(seq(seq(',', repeat(NEW_LINE)), $._lhs_lvalue_expr)),
        ),
      ),

    _indexer_argument_list: $ =>
      seq(
        // [ must be adjacent to the left value or question mark(?)
        alias($._element_accessor_left_bracket_extern, '['),
        repeat(NEW_LINE),
        choice(
          $.array_literal,
          $._primary_expression,
          $.binary_expression,
          $.cast_expression,
          $.prefix_unary_expression,
        ),
        repeat(NEW_LINE),
        ']',
      ),

    member_binding_expression: $ =>
      seq(
        token.immediate('.'),
        optional(NEW_LINE), // new line continues line
        field('name', $._member_identifier_after_accessor),
      ),

    // only appear after unary operators(except +-!) and cast
    // this can also appear after , in array_literal
    // but not allowed in _command_argument_array_literal
    _number_conditional_access: $ => {
      return prec(
        PREC.MEMBER_ACCESS,
        seq(
          field('condition', choice($.integer_literal, $.real_literal)),
          alias($._conditional_access_question_mark_extern, '?'),
          $.member_binding_expression,
        ),
      );
    },

    _conditional_dot_access_expr: $ => {
      return prec(
        PREC.MEMBER_ACCESS,
        seq(
          field('condition', choice($._indexable_expr, $.type_literal)),
          alias($._conditional_access_question_mark_extern, '?'),
          $.member_binding_expression,
        ),
      );
    },

    _conditional_element_access_expr: $ =>
      prec(
        PREC.MEMBER_ACCESS,
        seq(
          field('condition', $._indexable_expr),
          alias($._conditional_access_question_mark_extern, '?'),
          alias($._indexer_argument_list, $.element_binding_expression),
        ),
      ),

    // ${foo}?.bar?.baz
    // $a[0]?.b?.c
    // ${foo}?[0]
    conditional_access_expression: $ =>
      choice(
        $._conditional_dot_access_expr,
        $._conditional_element_access_expr,
      ),

    // NOTE: this requires only one expression, no terminator allowed
    parenthesized_expression: $ =>
      seq('(', seq(repeat(NEW_LINE), $._pipeline, repeat(NEW_LINE)), ')'),

    // NOTE: yes, you may have declaration constructs within sub blocks
    // e.g. $(class foo {})
    sub_expression: $ =>
      seq('$(', repeat($._terminator), optional($._script_element_list), ')'),
    array_expression: $ =>
      seq('@(', repeat($._terminator), optional($._script_element_list), ')'),

    // statement-block
    block: $ =>
      seq('{', repeat($._terminator), optional($._script_element_list), '}'),

    _function_argument: $ =>
      choice(
        $._primary_expression,
        $.prefix_unary_expression,
        $.cast_expression,
        $.binary_expression,
        $.conditional_expression,
      ),

    attribute_argument: $ => {
      return choice(
        $._function_argument,
        $.identifier,
        seq($.identifier, '=', repeat(NEW_LINE), $._function_argument),
      );
    },

    _attribute_arguments: $ =>
      prec.left(
        seq(
          $.attribute_argument,
          repeat(
            seq(
              repeat(NEW_LINE),
              // don't interpret it as binary expression of operator comma(,)
              token(prec(PREC.COMMA_BINARY + 1, ',')),
              repeat(NEW_LINE),
              $.attribute_argument,
            ),
          ),
        ),
      ),

    attribute_argument_list: $ =>
      seq(
        '(',
        repeat(NEW_LINE),
        optional(seq($._attribute_arguments, repeat(NEW_LINE))),
        ')',
      ),

    attribute: $ =>
      seq(
        '[',
        repeat(NEW_LINE),
        field('name', $._type_identifier),
        field('arguments', $.attribute_argument_list),
        repeat(NEW_LINE),
        ']',
      ),

    // NOTE: consumes trailing new lines
    attribute_list: $ =>
      prec.left(seq($.attribute, repeat(choice($.attribute, NEW_LINE)))),

    _parameter_annotation_list: $ =>
      seq(
        choice($.attribute, alias($.type_literal, $.type_constraint)),
        repeat(
          choice(
            choice($.attribute, alias($.type_literal, $.type_constraint)),
            NEW_LINE,
          ),
        ),
      ),

    // script-parameter
    parameter: $ =>
      seq(
        optional($._parameter_annotation_list),
        $.variable,
        optional(seq('=', repeat(NEW_LINE), $._function_argument)), // default value
      ),

    parameter_list: $ =>
      sep1(
        $.parameter,
        seq(
          repeat(NEW_LINE),
          token(prec(PREC.COMMA_BINARY + 1, ',')),
          repeat(NEW_LINE),
        ),
      ),

    param_block: $ =>
      seq(
        optional($.attribute_list),
        keyword('param'),
        repeat(NEW_LINE),
        '(',
        repeat(NEW_LINE),
        optional(seq($.parameter_list, repeat(NEW_LINE))),
        ')',
      ),

    named_block: $ =>
      choice(
        ...['begin', 'process', 'end', 'clean', 'dynamicparam'].map(name => {
          return seq(
            keyword(name),
            repeat(NEW_LINE),
            field('body', $.block),
            // trailing terminators are consumed by use-site
          );
        }),
      ),

    _named_block_list: $ =>
      prec.left(
        seq(
          $.named_block,
          repeat(
            choice($.named_block, seq(repeat1($._terminator), $.named_block)),
          ),
          repeat($._terminator),
        ),
      ),

    _script_element_list: $ => {
      // expression of head or in middle must have terminators
      // expression of tail can have optional terminators
      // block can self-terminate or with optional terminators
      // there's only two directions, one is head or middle, another is the tail
      const head = choice(
        seq($._script_element_with_block, repeat($._terminator)),
        seq($._script_element_without_block, repeat1($._terminator)),
      );

      const single_element = seq(
        choice($._script_element_without_block, $._script_element_with_block),
        repeat($._terminator),
      );

      const tail = single_element;

      const multiple_element = seq(repeat1(head), tail);

      return choice(single_element, multiple_element);
    },

    _script_block_body: $ =>
      choice($._named_block_list, $._script_element_list),

    _script_block_content: $ =>
      prec.left(
        choice(
          seq(
            $.param_block,
            repeat($._terminator),
            optional($._script_block_body),
          ),
          $._script_block_body,
        ),
      ),

    scriptblock_literal: $ =>
      seq('{', repeat($._terminator), optional($._script_block_content), '}'),

    hashtable_entry: $ =>
      seq(
        field(
          'key',
          choice(
            $.identifier,
            $._primary_expression,
            $.prefix_unary_expression,
            $.cast_expression,
          ),
        ),
        '=',
        repeat(NEW_LINE),
        field('value', $.expression),
      ),

    hashtable_literal: $ =>
      seq(
        '@{',
        repeat(NEW_LINE),
        optional(head_sep_termOpt($.hashtable_entry, repeat1($._terminator))),
        '}',
      ),

    // NOTE: the official spec includes a singular element value as array_literal too
    // e.g. 1 is a array_literal, that's a bad idea so I didn't do that
    array_literal: $ => {
      const starter_element = [
        $._primary_expression,
        $.prefix_unary_expression,
        $.cast_expression,
      ];

      // 1?.length can appear after comma
      const rest_element = [
        ...starter_element,
        alias($._number_conditional_access, $.conditional_access_expression),
      ];

      return prec.left(
        PREC.COMMA_BINARY,
        seq(
          choice(...starter_element),
          repeat1(seq(seq(',', repeat(NEW_LINE)), choice(...rest_element))),
        ),
      );
    },

    conditional_expression: $ => {
      const cond = [
        $.binary_expression,
        $.array_literal,
        $._primary_expression,
        $.prefix_unary_expression,
        $.cast_expression,
      ];

      const operand = choice(...cond, $.conditional_expression);

      return prec.right(
        PREC.TERNARY,
        seq(
          field('condition', choice(...cond)),
          '?',
          repeat(NEW_LINE),
          field('consequence', operand),
          repeat(NEW_LINE),
          ':',
          repeat(NEW_LINE),
          field('alternative', operand),
        ),
      );
    },

    _member_identifier_after_accessor: $ =>
      choice($.identifier, $._value, $.prefix_unary_expression),

    _dot_member_access_expr: $ => {
      return prec(
        PREC.MEMBER_ACCESS,
        seq(
          field(
            'expression',
            // _primary_expression without decimal number(no suffix), postfix_unary_expression
            choice(
              $._member_access_base,
              alias($._integer_literal_except_special, $.integer_literal),
              $.real_literal,
            ),
          ),
          alias($._dot_member_accessor_extern, '.'),
          repeat(NEW_LINE),
          field('name', $._member_identifier_after_accessor),
        ),
      );
    },

    _static_member_access_expr: $ => {
      return prec(
        PREC.MEMBER_ACCESS,
        seq(
          field('expression', $._member_access_base),
          token.immediate('::'),
          repeat(NEW_LINE),
          field('name', $._member_identifier_after_accessor),
        ),
      );
    },

    member_access_expression: $ => {
      return choice($._dot_member_access_expr, $._static_member_access_expr);
    },

    _indexable_expr: $ =>
      choice(
        // type literal and number literal are not allowed being indexed
        $._value_except_number_and_type,
        $._access_expr,
        $.invocation_expression,
      ),

    _member_access_base: $ => choice($._indexable_expr, $.type_literal),

    // NOTE: $foo[] also parses, but it seems a internal error recovery, we might not need to fix it.
    element_access_expression: $ =>
      prec(
        PREC.MEMBER_ACCESS,
        seq(field('expression', $._indexable_expr), $._indexer_argument_list),
      ),

    _method_arguments: $ => {
      return prec.left(
        seq(
          sep1(
            $._function_argument,
            seq(
              repeat(NEW_LINE),
              token(prec(PREC.COMMA_BINARY + 1, ',')),
              repeat(NEW_LINE),
            ),
          ),
          repeat(NEW_LINE),
        ),
      );
    },

    // NOTE: this can only used for method invocation as it requires adjacency
    // :base initializer doesn't
    method_argument_list: $ =>
      seq(
        token.immediate('('),
        repeat(NEW_LINE),
        optional($._method_arguments),
        ')',
      ),

    _method_invocation_argument: $ =>
      choice(
        $.method_argument_list,
        // shorthand form like $foo.bar{...}
        seq($._immediate_left_curly_brace_zw_extern, $.scriptblock_literal),
      ),

    _method_type_argument_list: $ =>
      seq(
        '[',
        comma_sep1(
          choice(
            $._type_identifier,
            seq('[', $.assembly_qualified_type_identifier, ']'),
          ),
        ),
        ']',
      ),

    // contextual when used as command argument
    _dot_member_invocation: $ => {
      return prec(
        PREC.INVOCATION,
        seq(
          field(
            'function',
            alias($._dot_member_access_expr, $.member_access_expression),
          ),
          optional(alias($._method_type_argument_list, $.type_argument_list)),
          field('arguments', $._method_invocation_argument),
        ),
      );
    },

    // NOTE: only member access expression can be called
    invocation_expression: $ =>
      prec(
        PREC.INVOCATION,
        seq(
          field(
            'function',
            choice(
              $.member_access_expression,
              alias(
                $._conditional_dot_access_expr,
                $.conditional_access_expression,
              ),
            ),
          ),
          optional(alias($._method_type_argument_list, $.type_argument_list)),
          field('arguments', $._method_invocation_argument),
        ),
      ),

    _cast_variable_expr: $ => {
      return prec.left(
        PREC.CAST,
        seq(
          field('type', alias($.type_literal, $.type_constraint)),
          field(
            'value',
            choice(
              $.variable,
              alias($._cast_variable_expr, $.cast_expression),
              $.attributed_expression,
            ),
          ),
        ),
      );
    },

    cast_expression: $ =>
      prec.left(
        PREC.CAST,
        seq(
          field('type', alias($.type_literal, $.type_constraint)),
          field(
            'value',
            choice(
              $._primary_expression,
              $.cast_expression,
              $.postfix_unary_expression,
              // NOTE: [int],1 is not a cast_expression but array_literal
              // https://github.com/PowerShell/PowerShell/blob/ef64132f0a6e8d0e05ae8dc23753931caa89be7f/src/System.Management.Automation/engine/parser/Parser.cs#L7179-L7193
              alias($._unary_expr_except_comma, $.prefix_unary_expression),
              alias(
                $._number_conditional_access,
                $.conditional_access_expression,
              ),
              $.attributed_expression,
            ),
          ),
        ),
      ),

    // with only one lvalue in parenthesis
    _parenthesized_lvalue_expr: $ =>
      seq(
        '(',
        repeat(NEW_LINE),
        choice(
          $._lhs_lvalue_expr,
          // nested ((($foo)))
          $._parenthesized_lvalue_expr,
        ),
        repeat(NEW_LINE),
        ')',
      ),

    // with at least two lvalue in parenthesis, hence list
    _parenthesized_lvalue_list: $ =>
      seq(
        '(',
        repeat(NEW_LINE),
        // can be nested (((((($foo, $bar))))))
        choice($._lvalue_list, $._parenthesized_lvalue_list),
        repeat(NEW_LINE),
        ')',
      ),

    assignment_expression: $ =>
      choice(
        seq(
          field(
            'left',
            choice(
              $._lhs_lvalue_expr,
              // alias($._parenthesized_lvalue_expr, $.parenthesized_expression),
            ),
          ),
          field(
            'operator',
            choice(
              '=',
              '+=',
              // regex is invisible in tree, use alias to visualize
              alias(token(widen_dash('-=', { insensitive: false })), '-='),
              '*=',
              '/=',
              '%=',
              '??=',
            ),
          ),
          repeat(NEW_LINE), // new line continues line
          field('right', $.expression),
        ),
        // $foo, $bar = ...
        seq(
          field(
            'left',
            $.array_literal,
            // choice(
            //   alias($._lvalue_list, $.array_literal),
            //   // alias($._parenthesized_lvalue_list, $.parenthesized_expression),
            // ),
          ),
          field('operator', '='), // multiple lvalue can only work on = operator
          repeat(NEW_LINE), // new line continues line
          field('right', $.expression),
        ),
      ),

    postfix_unary_expression: $ =>
      choice(
        ...[
          ['--', PREC.INC_DEC_POSTFIX],
          ['++', PREC.INC_DEC_POSTFIX],
        ].map(([operator, precedence]) => {
          return prec.right(
            precedence,
            seq(
              choice(
                $.variable,
                $.member_access_expression,
                $.element_access_expression,
              ),
              field(
                'operator',
                // @ts-ignore
                operator.includes('-')
                  ? // @ts-ignore
                    // oxfmt-ignore
                    // regex is invisible in tree, use alias to visualize
                    alias(token(widen_dash(operator, { insensitive: false })), operator)
                  : operator,
              ),
            ),
          );
        }),
      ),

    _unary_comma_expr: $ => {
      return prec.right(
        PREC.UNARY,
        seq(
          field('operator', ','),
          repeat(NEW_LINE),
          choice(
            $._primary_expression,
            $.cast_expression,
            $.prefix_unary_expression,
            alias(
              $._number_conditional_access,
              $.conditional_access_expression,
            ),
          ),
        ),
      );
    },

    _unary_expr_except_comma: $ => {
      return choice(
        ...[
          ['-not', PREC.UNARY],
          ['!', PREC.UNARY],
          ['-bnot', PREC.UNARY],

          ['-', PREC.UNARY],
          ['+', PREC.UNARY],

          ['--', PREC.UNARY],
          ['++', PREC.UNARY],

          ['-join', PREC.UNARY],
          ['-split', PREC.UNARY],
          ['-isplit', PREC.UNARY],
          ['-csplit', PREC.UNARY],
        ].map(([operator, precedence]) => {
          return prec.right(
            precedence,
            seq(
              field(
                'operator',
                // @ts-ignore
                operator.includes('-')
                  ? // @ts-ignore
                    // regex is invisible in tree, use alias to visualize
                    alias(token(widen_dash(operator)), operator)
                  : operator,
              ),
              repeat(NEW_LINE), // new line continues line
              // @ts-ignore
              ['++', '--'].includes(operator)
                ? choice(
                    $.variable,
                    $.member_access_expression,
                    $.element_access_expression,
                  )
                : choice(
                    $._primary_expression,
                    $.cast_expression,
                    $.prefix_unary_expression,
                    // @ts-ignore
                    // unary expr except +-! additionally support null-coalescing for numbers
                    // e.g. -not 1?.length
                    ...(['+', '-', '!'].includes(operator)
                      ? []
                      : [
                          alias(
                            $._number_conditional_access,
                            $.conditional_access_expression,
                          ),
                        ]),
                  ),
            ),
          );
        }),
      );
    },

    prefix_unary_expression: $ =>
      choice($._unary_comma_expr, $._unary_expr_except_comma),

    _binary_operand: $ =>
      choice(
        $._primary_expression,
        $.prefix_unary_expression,
        $.cast_expression,
        $.array_literal,
        $.binary_expression,
      ),

    binary_expression: $ => {
      const choices = [
        ...[
          ['-and', PREC.LOGICAL_BINARY],
          ['-or', PREC.LOGICAL_BINARY],
          ['-xor', PREC.LOGICAL_BINARY],

          ['-band', PREC.BITWISE_BINARY],
          ['-bxor', PREC.BITWISE_BINARY],
          ['-bor', PREC.BITWISE_BINARY],

          ['-shr', PREC.COMPARISON],
          ['-shl', PREC.COMPARISON],

          ['-f', PREC.FORMAT_OPERATOR],
          ['..', PREC.RANGE_OPERATOR],

          ['+', PREC.ADDITIVE_BINARY],
          ['-', PREC.ADDITIVE_BINARY],

          ['*', PREC.MULTIPLICATIVE_BINARY],
          ['/', PREC.MULTIPLICATIVE_BINARY],
          ['%', PREC.MULTIPLICATIVE_BINARY],

          ['??', PREC.COALESCING_BINARY],
        ].map(([operator, precedence]) => {
          return prec.left(
            precedence,
            seq(
              field('left', $._binary_operand),
              field(
                'operator',
                // @ts-ignore
                operator.includes('-')
                  ? // @ts-ignore
                    // regex is invisible in tree, use alias to visualize
                    alias(token(widen_dash(operator)), operator)
                  : operator,
              ),
              repeat(NEW_LINE),
              field('right', $._binary_operand),
            ),
          );
        }),

        ...STRING_CASE_AWARED_BINARY_OPERATORS.concat(
          '-join',
          '-is',
          '-isnot',
          '-as',
        ).map(operator => {
          return prec.left(
            PREC.COMPARISON,
            seq(
              field('left', $._binary_operand),
              field(
                'operator',
                // regex is invisible in tree, use alias to visualize
                alias(token(widen_dash(operator)), operator),
              ),
              repeat(NEW_LINE), // new line continues line
              field('right', $._binary_operand),
            ),
          );
        }),
      ];

      return choice(...choices);
    },

    /**
     * Statement Expression
     */

    _cond: $ =>
      seq(
        '(',
        repeat(NEW_LINE),
        field('condition', $._pipeline),
        repeat(NEW_LINE),
        ')',
      ),

    // NOTE: dynamic prec applied because it might be parsed as command
    elseif_clause: $ =>
      prec.dynamic(
        1,
        seq(
          keyword('elseif'),
          repeat(NEW_LINE),
          $._cond,
          repeat(NEW_LINE),
          field('consequence', $.block),
        ),
      ),

    if_expression: $ =>
      seq(
        keyword('if'),
        repeat(NEW_LINE),
        $._cond,
        repeat(NEW_LINE),
        field('consequence', $.block),
        repeat(seq(repeat(NEW_LINE), field('alternative', $.elseif_clause))),
        optional(
          prec.dynamic(
            1,
            seq(
              repeat(NEW_LINE),
              keyword('else'),
              repeat(NEW_LINE),
              field('alternative', $.block),
            ),
          ),
        ),
      ),

    _for_cond: $ => {
      // the tricky part is
      // the three parts can either be absent
      // When next part is missing the terminator can be
      // either ; + newlines:opt or newlines or even absent
      // When previous part is missing, the ; + new lines are mandatory
      // that means it needs to backtrack to count ; to decide whether current
      // field is the initializer or condition or update
      // However we really do backtracking, we just list all possibilities
      // with different terminators for forward and backward

      // the first leading newlines are consumed by outer rule
      // so the terminator for backward don't consume newlines in lhs
      const backward_terminator = seq(';', repeat(NEW_LINE));

      // NOTE: if there is a _pipeline before ;
      // the ; must be in same line, hence no left newlines allowed
      const forward_terminator = choice(
        seq(';', repeat(NEW_LINE)),
        repeat1(NEW_LINE),
      );

      const forward = [
        // forward
        // for(-;)
        seq(field('initializer', $._pipeline), optional(forward_terminator)),
        // for(-;-;)
        seq(
          field('initializer', $._pipeline),
          forward_terminator,
          field('condition', $._pipeline),
          optional(forward_terminator),
        ),
        // for(-;-;-)
        seq(
          field('initializer', $._pipeline),
          forward_terminator,
          field('condition', $._pipeline),
          forward_terminator,
          field('update', $._pipeline),
          repeat(NEW_LINE),
        ),
      ];

      const backward = [
        // for(;-;-)
        seq(
          backward_terminator,
          field('condition', $._pipeline),
          forward_terminator,
          field('update', $._pipeline),
          repeat(NEW_LINE),
        ),
        // for(;;-)
        seq(
          backward_terminator,
          backward_terminator,
          field('update', $._pipeline),
          repeat(NEW_LINE),
        ),
      ];

      // for(-;;-)
      const empty_in_middle = seq(
        seq(
          field('initializer', $._pipeline),
          backward_terminator,
          backward_terminator,
          field('update', $._pipeline),
          repeat(NEW_LINE),
        ),
      );

      // for(;-;)
      const only_middle = seq(
        backward_terminator,
        field('condition', $._pipeline),
        backward_terminator, // this is special, the middle must use two explicit ; to distinguish
      );

      // the completely empty case is already handled by outer use site
      // so this should handle at least one ;
      // and must start with ; because the previous new lines are consumed by outer rule
      // also there's at most two ; allowed here
      const empty = seq(
        seq(';', repeat(NEW_LINE)),
        optional(seq(';', repeat(NEW_LINE))),
      );

      return choice(
        ...forward,
        ...backward,
        empty_in_middle,
        only_middle,
        empty,
      );
    },

    for_expression: $ => {
      return seq(
        keyword('for'),
        repeat(NEW_LINE),
        '(',
        repeat(NEW_LINE),
        optional($._for_cond), // trailing newlines consumed inside
        ')',
        repeat(NEW_LINE),
        field('body', $.block),
      );
    },

    foreach_expression: $ =>
      seq(
        keyword('foreach'),
        repeat(NEW_LINE),
        '(',
        repeat(NEW_LINE),
        field('left', $.variable),
        repeat(NEW_LINE),
        keyword('in'),
        repeat(NEW_LINE),
        field('right', $._pipeline),
        repeat(NEW_LINE),
        ')',
        repeat(NEW_LINE),
        field('body', $.block),
      ),

    while_expression: $ =>
      seq(
        keyword('while'),
        repeat(NEW_LINE),
        $._cond,
        repeat(NEW_LINE),
        field('body', $.block),
      ),

    do_expression: $ =>
      prec.right(
        seq(
          keyword('do'),
          repeat(NEW_LINE),
          field('body', $.block),
          repeat(NEW_LINE),
          choice(keyword('while'), keyword('until')),
          repeat(NEW_LINE),
          $._cond,
        ),
      ),

    // same structure like _cond but different field name?
    _switch_value: $ =>
      seq(
        '(',
        repeat(NEW_LINE),
        field('value', $._pipeline),
        repeat(NEW_LINE),
        ')',
      ),

    _switch_file: $ =>
      seq(
        match_parameter({ full: 'File', minimal: 'f' }),
        repeat(NEW_LINE),
        // https://github.com/PowerShell/PowerShell/blob/ef64132f0a6e8d0e05ae8dc23753931caa89be7f/src/System.Management.Automation/engine/parser/Parser.cs#L6396-L6396
        $._command_argument,
      ),

    _switch_common_flag: _ =>
      choice(
        ...['Regex', 'Wildcard', 'Exact'].map(p => {
          return match_parameter({ full: p, minimal: p[0] });
        }),
      ),

    switch_clause: $ =>
      choice(
        // https://github.com/PowerShell/PowerShell/blob/ef64132f0a6e8d0e05ae8dc23753931caa89be7f/src/System.Management.Automation/engine/parser/Parser.cs#L6398-L6398
        seq(
          $._command_argument,
          repeat(NEW_LINE),
          $.block,
          repeat($._terminator),
        ),
        seq(
          keyword('default'),
          repeat(NEW_LINE),
          $.block,
          repeat($._terminator),
        ),
      ),

    // at least one branch
    switch_body: $ => seq('{', repeat(NEW_LINE), repeat1($.switch_clause), '}'),

    switch_expression: $ => {
      const casesensitive = match_parameter({
        full: 'CaseSensitive',
        minimal: 'c',
      });

      return seq(
        keyword('switch'),
        repeat(NEW_LINE),
        choice(
          // switch on a value. No newline is allowed between flags and '('.
          $._switch_value,
          seq(repeat1($._switch_common_flag), $._switch_value),
          seq(casesensitive, $._switch_value),
          seq(repeat1($._switch_common_flag), casesensitive, $._switch_value),

          // switch on a file.
          $._switch_file,
          seq(repeat1($._switch_common_flag), $._switch_file),
          seq(casesensitive, $._switch_file),
          seq(repeat1($._switch_common_flag), casesensitive, $._switch_file),
        ),
        repeat(NEW_LINE), // new lines after -file foo or (value)
        $.switch_body,
      );
    },

    catch_type_list: $ =>
      prec.right(
        seq(
          sep1(
            alias($.type_literal, $.type_constraint),
            seq(repeat(NEW_LINE), ',', repeat(NEW_LINE)),
          ),
          repeat(NEW_LINE),
        ),
      ),

    catch_clause: $ =>
      seq(
        keyword('catch'),
        optional(seq(repeat(NEW_LINE), $.catch_type_list)),
        repeat(NEW_LINE),
        field('body', $.block),
      ),

    finally_cause: $ =>
      seq(keyword('finally'), repeat(NEW_LINE), field('body', $.block)),

    try_expression: $ =>
      seq(
        keyword('try'),
        repeat(NEW_LINE),
        field('body', $.block),
        repeat(NEW_LINE),
        repeat($.catch_clause),
        repeat(NEW_LINE),
        optional($.finally_cause),
      ),

    // NOTE: prefix_unary_expression is not working here(although syntactically valid)
    // hence I didn't include it here
    _label_expr: $ => choice($.identifier, $._primary_expression),

    break_statement: $ =>
      seq(keyword('break'), field('label', optional($._label_expr))),

    continue_statement: $ =>
      seq(keyword('continue'), field('label', optional($._label_expr))),

    return_statement: $ => seq(keyword('return'), optional($._pipeline)),
    exit_statement: $ => seq(keyword('exit'), optional($._pipeline)),
    throw_statement: $ => seq(keyword('throw'), optional($._pipeline)),

    labeled_expression: $ =>
      seq(
        field('label', $.label), // :foo
        repeat(NEW_LINE),
        field(
          'body',
          choice(
            $.switch_expression,
            $.for_expression,
            $.foreach_expression,
            $.while_expression,
            $.do_expression,
          ),
        ),
      ),

    trap_statement: $ =>
      seq(
        keyword('trap'),
        optional(
          seq(repeat(NEW_LINE), alias($.type_literal, $.type_constraint)),
        ),
        repeat(NEW_LINE),
        field('body', $.block),
      ),

    data_expression: $ =>
      seq(
        keyword('data'),
        optional(seq(repeat(NEW_LINE), alias($.identifier, $.variable_name))),
        optional(
          seq(
            repeat(NEW_LINE),
            match_parameter({ full: 'SupportedCommand', minimal: 's' }),
            $._command_argument,
          ),
        ),
        repeat(NEW_LINE),
        field('body', $.block),
      ),

    /**
     * Declaration
     */

    _function_block_without_param: $ =>
      seq('{', repeat(NEW_LINE), optional($._script_block_body), '}'),

    function_declaration: $ => {
      return prec.right(
        seq(
          choice(keyword('function'), keyword('filter')),
          repeat(NEW_LINE),
          // see: https://github.com/PowerShell/PowerShell/blob/ef64132f0a6e8d0e05ae8dc23753931caa89be7f/src/System.Management.Automation/engine/parser/Parser.cs#L5331-L5331
          field(
            'name',
            choice(
              make_argument_generic_token($, { is_start: true }),
              alias($._command_argument_concatenation, $.concatenation),
            ),
          ),
          repeat(NEW_LINE),
          choice(
            // function foo { param(...) }
            seq(
              // empty outer list also allowed when param block is present
              // really dirty parser design of pwsh
              optional(seq('(', repeat(NEW_LINE), ')', repeat(NEW_LINE))),
              field('body', alias($.scriptblock_literal, $.block)),
            ),
            // function foo(...) {}
            seq(
              '(',
              repeat(NEW_LINE),
              seq($.parameter_list, repeat(NEW_LINE)),
              ')',
              repeat(NEW_LINE),
              field('body', alias($._function_block_without_param, $.block)),
            ),
          ),
        ),
      );
    },

    enum_member: $ =>
      seq(
        // https://github.com/PowerShell/PowerShell/blob/ef64132f0a6e8d0e05ae8dc23753931caa89be7f/src/System.Management.Automation/engine/parser/Parser.cs#L4835-L4835
        field('name', $.identifier),
        optional(seq('=', field('value', $._function_argument))),
      ),

    enum_declaration: $ =>
      seq(
        optional($.attribute_list),
        keyword('enum'),
        repeat(NEW_LINE),
        // https://github.com/PowerShell/PowerShell/blob/ef64132f0a6e8d0e05ae8dc23753931caa89be7f/src/System.Management.Automation/engine/parser/Parser.cs#L4720-L4720
        field('name', $.identifier),
        field(
          'underlying_type',
          optional(seq(':', repeat(NEW_LINE), $._type_identifier)),
        ),
        repeat(NEW_LINE),
        '{',
        repeat(NEW_LINE),
        optional(head_sep_termOpt($.enum_member, repeat1($._terminator))),
        '}',
      ),

    _class_member_modifier: $ =>
      alias(choice(keyword('hidden'), keyword('static')), $.modifier),

    _class_member_annotation_list: $ =>
      prec.left(
        seq(
          choice(
            $.attribute,
            alias($.type_literal, $.type_constraint),
            $._class_member_modifier,
          ),
          repeat(
            choice(
              choice(
                $.attribute,
                alias($.type_literal, $.type_constraint),
                $._class_member_modifier,
              ),
              NEW_LINE,
            ),
          ),
        ),
      ),

    property_declaration: $ => {
      return seq(
        optional($._class_member_annotation_list),
        field('property', $.variable),
        optional(seq('=', repeat(NEW_LINE), $._function_argument)),
      );
    },

    // no attribute allowed compare to script parameter
    method_parameter: $ =>
      seq(
        field(
          'type',
          optional(
            seq(alias($.type_literal, $.type_constraint), repeat(NEW_LINE)),
          ),
        ),
        $.variable,
        // This must be an external token: a parameter default may put `=` on
        // a later line, possibly after blank lines. With a normal
        // `repeat(NEW_LINE) '='` sequence, the parser has to decide at each
        // newline whether the parameter ends or a default follows. Neither
        // prec.left nor prec.right handles both `$x\n)` and `$x\n=\nvalue`.
        // The scanner looks ahead and emits `=` only when it is actually there.
        optional(
          seq(
            alias($._method_parameter_equal, '='),
            repeat(NEW_LINE),
            $._function_argument,
          ),
        ),
      ),

    method_parameter_list: $ =>
      prec.right(
        seq(
          '(',
          repeat(NEW_LINE),
          optional(
            seq(
              sep1(
                $.method_parameter,
                seq(
                  repeat(NEW_LINE),
                  token(prec(PREC.COMMA_BINARY + 1, ',')),
                  repeat(NEW_LINE),
                ),
              ),
              repeat(NEW_LINE),
            ),
          ),
          ')',
        ),
      ),

    // Foo() {} can be a ctor or method
    // when no :base() followed
    // prec method in this case
    method_declaration: $ =>
      prec(
        1,
        seq(
          optional($._class_member_annotation_list),
          field('name', $.identifier),
          field('parameters', $.method_parameter_list),
          repeat(NEW_LINE),
          field('body', $.block),
        ),
      ),

    constructor_initializer: $ =>
      seq(
        ':',
        repeat(NEW_LINE),
        keyword('base'),
        repeat(NEW_LINE),
        '(',
        repeat(NEW_LINE),
        optional($._method_arguments),
        ')',
      ),

    // constructor can't have type constraint
    _constructor_annotation_list: $ =>
      prec.left(
        seq(
          choice($.attribute, $._class_member_modifier),
          repeat(
            choice(choice($.attribute, $._class_member_modifier), NEW_LINE),
          ),
        ),
      ),

    constructor_declaration: $ =>
      seq(
        optional($._constructor_annotation_list),
        field('name', $.identifier),
        repeat(NEW_LINE),
        field('parameters', $.method_parameter_list),
        optional(seq(repeat(NEW_LINE), $.constructor_initializer)),
        repeat(NEW_LINE),
        field('body', $.block),
      ),

    base_type_list: $ =>
      seq(
        ':',
        repeat(NEW_LINE),
        sep1($._type_identifier, seq(repeat(NEW_LINE), ',', repeat(NEW_LINE))),
      ),

    class_declaration: $ =>
      seq(
        optional($.attribute_list),
        keyword('class'),
        repeat(NEW_LINE),
        // https://github.com/PowerShell/PowerShell/blob/ef64132f0a6e8d0e05ae8dc23753931caa89be7f/src/System.Management.Automation/engine/parser/Parser.cs#L4248-L4248
        field('name', $.identifier),
        optional(seq(repeat(NEW_LINE), $.base_type_list)),
        repeat(NEW_LINE),
        '{',
        repeat(NEW_LINE),
        optional(
          head_sep_termOpt(
            choice(
              $.property_declaration,
              // method-like declarations can be in same line
              // without any terminator
              repeat1($.method_declaration),
              repeat1($.constructor_declaration),
            ),
            repeat1($._terminator),
          ),
        ),
        '}',
      ),

    // no new line allowed, has to be in same line
    // NOTE: non-top-level using are parsed as command
    // because this rule is only used in head of source_file
    // but I think it's fine, it's pretty rare
    using_directive: $ => {
      const name = choice(
        $._string_literal,
        $._command_argument_concatenation,
        make_argument_generic_token($, { is_start: true }),
      );

      return seq(
        keyword('using'),
        choice(
          seq(
            // namespace and assembly share same name pattern
            choice(keyword('namespace'), keyword('assembly')),
            name,
          ),
          seq(
            // module name has additional hashtable form
            keyword('module'),
            choice(name, $.hashtable_literal),
          ),
        ),
      );
    },

    // has to be lower than class_declaration
    // see command rule for same reason
    identifier: _ => SIMPLE_NAME_PATTERN_U_RE,

    /**
     * Command
     */

    // only escaped_character and quoted string can be concatenated
    // e.g. ec"ho" hi
    // e.g. `write-"output" hi
    _command_name_concatenation: $ =>
      seq(
        choice(make_command_name_generic_token($), $.escaped_character),
        repeat1(
          seq(
            $._concat,
            choice(
              make_argument_generic_token($, { is_start: false }),
              $.escaped_character,
              alias($._double_quote_command_name_token, $.expandable_string),
              alias($._single_quote_command_name_token, $.verbatim_string),
              // NOTE: variable and sub_expression are not expanded in command name concatenation
              // hence we use regex to get a flat node
              alias(/\$\{[^}\u0060]+}/, $.generic_token), // braced variable
              // simple variable
              alias(
                choice(
                  new RegExp(`\\$${VARIABLE_NAME_U_RE.source}`, 'u'),
                  /\$(\^|\$|\?)/, // preserved variable names
                ),
                $.generic_token,
              ),
              // .*? somehow not working, this is a workaround
              // not accurate because nested () would produce error
              // but it's good for now, it's super rare
              alias(/\$\([^()\r\n]*\)/, $.generic_token),
            ),
          ),
        ),
      ),

    /**
     * echo $(1)foo # two args
     * echo $#$foo # concat, generic_token + variable
     * echo $^$foo # concat, variable + variable
     * echo $ # generic_token
     * echo foo$#bar # generic_token
     * echo ${ # continues
     * echo $( # continues
     * echo $) # error
     * echo $} # error
     */
    // What's special is the $
    // When $ appears in the concatenation
    // it might be a variable or generic_token.
    // A simple regex starter+repeat can't handle this well,
    // because a valid variable can be recognized as generic_token.
    // If we exclude $ in the char set,
    // it would fail to match non-variable generic_token like $#
    // Bare $ is handled by _command_argument instead. If it were
    // allowed here, the shared $ terminal and the zero-width _concat token
    // would make $foo and $foo$bar parse as generic concatenations.
    _command_argument_concatenation: $ => {
      return seq(
        choice(
          make_argument_generic_token($, { is_start: true }),
          $.variable,
          $.escaped_character,
        ),
        repeat1(
          seq(
            $._concat,
            choice(
              make_argument_generic_token($, { is_start: false }),
              $.escaped_character,
              $.expandable_string,
              $.verbatim_string,
              $.sub_expression,
              $.variable,
              alias($._escaped_whitespace, $.escaped_character),
            ),
          ),
        ),
      );
    },

    command_parameter: $ =>
      seq(
        $._command_parameter_extern,
        // -Verbose:$false
        optional(
          seq(token.immediate(':'), field('value', $._command_argument)),
        ),
      ),

    _command_argument_array_literal: $ => {
      return prec.left(
        PREC.COMMA_BINARY,
        seq(
          // can't be nested
          $._command_argument_except_array_literal,
          repeat1(
            seq(
              seq(',', repeat(NEW_LINE)),
              $._command_argument_except_array_literal,
            ),
          ),
        ),
      );
    },

    _command_argument_except_array_literal: $ =>
      choice(
        make_argument_generic_token($, { is_start: true }),
        alias($._command_argument_concatenation, $.concatenation),
        $.literal,
        $.variable,
        $.splatted_variable,
        // every expression with operands as command argument should be braced
        $.sub_expression,
        $.array_expression,
        $.parenthesized_expression,
        $.scriptblock_literal,
        $.hashtable_literal,

        alias($._dot_member_access_expr, $.member_access_expression), // only $foo.bar is allowed, [foo]::bar is invalid
        $.element_access_expression,

        alias($._dot_member_invocation, $.invocation_expression),
        $.escaped_character,
      ),

    // TODO: verbatim command arg --%
    // what can appear as command argument
    _command_argument: $ =>
      choice(
        $._command_argument_except_array_literal,
        alias($._command_argument_array_literal, $.array_literal),
      ),

    // NOTE: Keep this rule BELOW statement declarations such as
    // break_statement, continue_statement, return_statement, and
    // function_declaration.
    //
    // Tree-sitter assigns lexical token IDs in grammar traversal order. When a
    // keyword token and command_name generic_token match the same length and
    // precedence, the earlier/lower token ID wins. Moving `command` above those
    // declarations makes `break` and `function` lex as command names instead of
    // their statement forms. Longer tokens such as `breakfoo` and `functionfoo`
    // still win through longest-match.
    command: $ =>
      prec.left(
        seq(
          choice(
            field('name', $.command_name),
            seq(
              choice('&', '.'),
              field('name', alias($._command_argument, $.command_name)),
            ),
          ),
          repeat(
            choice(
              // value only
              field('argument', $._command_argument),
              // -parameter:value
              // note that in "-foo bar" bar is not associated with -foo
              field('parameter', $.command_parameter),
            ),
          ),
        ),
      ),

    pipeline: $ =>
      prec.right(
        PREC.PIPE,
        seq(
          choice(
            $._not_statement_expr_except_assignment,
            $.command,
            $.redirected_expression,
          ),
          repeat1(
            seq(
              choice(
                // trailing pipe
                seq('|', repeat(NEW_LINE)),
                // leading pipe
                seq(alias($._leading_pipe_continuation, '|'), repeat(NEW_LINE)),
              ),
              $.command,
            ),
          ),
        ),
      ),

    file_redirection: $ =>
      // if redirection_descriptor presents, it requires adjacency to >
      // if not present, no adjacency required, so we separated it with two seq
      // instead of using optional($.redirection_descriptor)
      choice(
        seq(
          field('descriptor', $.redirection_descriptor),
          // choice of tokens made visible in tree
          choice(token.immediate('>'), token.immediate('>>')),
          // https://github.com/PowerShell/PowerShell/blob/ef64132f0a6e8d0e05ae8dc23753931caa89be7f/src/System.Management.Automation/engine/parser/Parser.cs#L6180-L6180
          field('destination', $._command_argument),
        ),
        // without a descriptor `>` is separated from the command by whitespace
        seq(
          choice(token('>'), token('>>')),
          // https://github.com/PowerShell/PowerShell/blob/ef64132f0a6e8d0e05ae8dc23753931caa89be7f/src/System.Management.Automation/engine/parser/Parser.cs#L6180-L6180
          field('destination', $._command_argument),
        ),
      ),

    variable_redirection: $ => {
      const dest = field(
        'destination',
        alias(
          token(
            // prec against file_redirection
            // as variable:foo is a valid _command_argument
            prec(
              1,
              seq(
                insensitive('variable:'),
                token.immediate(VARIABLE_NAME_U_RE),
              ),
            ),
          ),
          $.variable_qualifier,
        ),
      );
      // if redirection_descriptor presents, it requires adjacency to >
      // if not present, no adjacency required, so we separated it with two seq
      // instead of using optional($.redirection_descriptor)
      return choice(
        seq(
          field('descriptor', $.redirection_descriptor),
          // choice of tokens made visible in tree
          choice(token.immediate('>'), token.immediate('>>')),
          dest,
        ),
        seq(choice(token('>'), token('>>')), dest),
      );
    },

    stream_redirection: $ =>
      seq(
        field('descriptor', $.redirection_descriptor),
        token.immediate('>&'),
        // can only redirect to 1 and 2 stream
        field(
          'destination',
          // choice of tokens made visible in tree
          choice(token.immediate('1'), token.immediate('2')),
        ),
      ),

    redirected_expression: $ =>
      prec.right(
        PREC.REDIRECT,
        seq(
          field(
            'body',
            choice(
              $._not_statement_expr_except_assignment,
              $.command,
              $.pipeline,
            ),
          ),
          repeat1(
            field(
              'redirection',
              choice(
                $.variable_redirection,
                $.file_redirection,
                $.stream_redirection,
              ),
            ),
          ),
        ),
      ),

    // everything is literal except escaped_character
    // https://github.com/PowerShell/PowerShell/blob/ef64132f0a6e8d0e05ae8dc23753931caa89be7f/src/System.Management.Automation/engine/parser/Parser.cs#L6363-L6364
    _double_quote_command_name_token: $ => {
      return seq(
        DOUBLE_QUOTE_SET_RE,
        repeat(
          choice(
            new RegExp(`[^\u0060${DOUBLE_QUOTES.join('')}]`),
            $.escaped_character,
            alias(
              token(
                new RegExp(
                  `[${DOUBLE_QUOTES.join('')}][${DOUBLE_QUOTES.join('')}]`,
                ),
              ),
              $.escaped_character,
            ), // escaped "
          ),
        ),
        DOUBLE_QUOTE_SET_RE,
      );
    },

    // everything is literal except escaped single quote
    _single_quote_command_name_token: $ =>
      seq(
        SINGLE_QUOTE_SET_RE,
        repeat(
          choice(
            new RegExp(`[^${SINGLE_QUOTES.join('')}]`),
            alias(
              token(
                new RegExp(
                  `[${SINGLE_QUOTES.join('')}][${SINGLE_QUOTES.join('')}]`,
                ),
              ),
              $.escaped_character,
            ), // escaped '
          ),
        ),
        SINGLE_QUOTE_SET_RE,
      ),

    // command name with no invocation operator, e.g
    // ec'ho' foo
    // ec"`ho" foo
    // ec`ho foo
    // `write-output hi
    command_name: $ =>
      choice(
        alias($._command_name_concatenation, $.concatenation),
        make_command_name_generic_token($),
      ),

    chain: $ => {
      // background_expression can't appear in as operand
      const operand = choice(
        $._not_statement_expr_except_assignment,

        $.command,
        $.pipeline,
        $.redirected_expression,
        $.chain,
      );

      return prec.left(
        PREC.PIPELINE_CHAIN,
        seq(operand, choice('&&', '||'), repeat(NEW_LINE), operand),
      );
    },

    background_expression: $ =>
      seq(
        // background_expression can't nest
        choice(
          $._not_statement_expr_except_assignment,
          $.command,
          $.pipeline,
          $.redirected_expression,
          $.chain,
        ),
        '&',
      ),

    /**
     * Comment
     */

    // see: input-character
    // NOTE: extras can't contain non-terminals
    // so a dedicated rule for #requires comment is not possible
    // with preserved structure like hashtable
    // so we won't have a dedicated #requires comment rule here
    line_comment: _ => token(prec(-10, /#[^\r\n]*/)),

    // NOTE: doc comment can appear in both line comment and block comment
    // so we can't really make them a dedicated structural rule here
    // it should be implemented as yet another grammar and apply injection on comment node
    // just like jsdoc
    block_comment: _ => token(prec(-10, /<#[^#]*#+(?:[^>#][^#]*#+)*>/)),

    /**
     * Types
     */

    // Version=1.0.0.0 or PublicKeyToken=b77a5c561934e089
    // simplified since it's rarely used
    assembly_attribute: $ =>
      seq(
        field('name', $.identifier),
        '=',
        field(
          'value',
          choice(alias(token(/\d+(\.\d+)*/), $.assembly_version), $.identifier),
        ),
      ),

    // minimal case: type_identifier, assembly_name
    // complex case: type_identifier, assembly_name, Version=1.0.0.0, ...
    assembly_qualified_type_identifier: $ =>
      prec.left(
        seq(
          alias($._type_identifier, $.type_identifier),
          ',',
          alias(choice($.identifier, sep1($.identifier, '.')), $.assembly_name), // assembly name, can be something like mscorlib or System.Private.CoreLib
          optional(seq(',', comma_sep1($.assembly_attribute))),
        ),
      ),

    // `n after type name, n should greater than 0
    // NOTE: double backtick is somehow allowed, just quirky
    type_argument_count_specifier: _ =>
      token.immediate(seq(/\u0060\u0060?/, /[1-9]\d*/)),

    // this differs from _method_type_argument_list
    // where a simple type argument can be wrapped within an extra []
    // e.g. [Func[[System.IO.FileInfo], [string], [object]]]
    // it's equivalent to [Func[System.IO.FileInfo, string, object]]
    type_argument_list: $ =>
      seq(
        '[',
        comma_sep1(
          choice(
            $._type_identifier,
            seq(
              '[',
              choice($._type_identifier, $.assembly_qualified_type_identifier),
              ']',
            ),
          ),
        ),
        ']',
      ),

    // +A+B`n+C`n
    nested_type_specifier: $ =>
      seq(
        '+',
        sep1(seq($.identifier, optional($.type_argument_count_specifier)), '+'),
      ),

    // see: https://learn.microsoft.com/en-us/dotnet/fundamentals/reflection/specifying-fully-qualified-type-names#specify-generic-types
    // qualified type name(with . and +) without argument list at the end
    // A`n+B`n+C[d, e, ...]
    // A.B.C`n+D`n+E[f, g, ...]
    qualified_type_identifier: $ =>
      seq(
        // A`n
        // A.B.C`n
        seq(
          choice($.identifier, $.dot_qualified_path),
          optional($.type_argument_count_specifier),
        ),
        optional($.nested_type_specifier),
        optional($.type_argument_list),
      ),

    // type name without type argument list
    _type_identifier: $ =>
      choice(
        $.identifier,
        $.qualified_type_identifier,
        $.array_type_identifier,
      ),

    _base_type_literal: $ =>
      seq(
        '[',
        choice($._type_identifier, $.assembly_qualified_type_identifier),
        ']',
      ),

    type_literal: $ => choice($._base_type_literal, $._array_type_literal),

    array_rank_specifier: _ => seq('[', repeat(','), ']'),

    // NOTE: this is recursive
    array_type_identifier: $ =>
      seq(
        field('element_type', $._type_identifier),
        field('rank', $.array_rank_specifier),
      ),

    _array_type_literal: $ => prec(1, seq('[', $.array_type_identifier, ']')),
  },
});

/**
 * Creates a rule to match one or more of the rules separated by `separator`
 *
 * @param {RuleOrLiteral} rule
 *
 * @param {RuleOrLiteral} separator
 *
 * @returns {SeqRule}
 */
function sep1(rule, separator) {
  return seq(rule, repeat(seq(separator, rule)));
}

/**
 * Creates a rule to match one or more of the rules separated by `,`
 *
 * @param {RuleOrLiteral} rule
 *
 * @returns {SeqRule}
 */
function comma_sep1(rule) {
  return sep1(rule, ',');
}
/**
 * @param {string} word
 * @returns {RustRegex}
 */
function insensitive(word) {
  return new RustRegex(`(?i)${word}`);
}

/**
 * @param {string} word
 * @param {{alias: boolean}} [opts]
 * @returns {RustRegex}
 */
function keyword(word, opts) {
  opts = opts ?? { alias: true };
  const regex = insensitive(word);
  return opts.alias ? alias(regex, word) : regex;
}

/**
 * pwsh supports 4 variants of dash character
 * widen -(U+002D) to all variants when you are confident it should
 * @warning This function does not escape the input string
 * @param {string} str
 * @param {{insensitive: boolean}} [opts]
 * @returns {RustRegex}
 */
function widen_dash(str, opts) {
  opts = opts ?? { insensitive: true };
  const widen = str.replaceAll('-', `[${DASHES.join('')}]`);
  return new RustRegex(`${opts.insensitive ? '(?i)' : ''}${widen}`);
}

/**
 * An optional sequence of rules separated by {separator}, with an optional trailing {rule}
 * sep + rule
 * @param {Rule} rule
 * @param {Rule} separator
 * @returns {SeqRule}
 */
function sep_tailOpt(rule, separator) {
  return seq(repeat(seq(optional(rule), separator)), optional(rule));
}

/**
 * An mandatory sequence of rules separated by {terminator}, with an optional trailing terminator
 * head + sep + optional(terminator)
 * @param {Rule} rule
 * @param {Rule} terminator
 * @returns {SeqRule}
 */
function head_sep_termOpt(rule, terminator) {
  return seq(rule, repeat(seq(terminator, rule)), optional(terminator));
}

/**
 * @example match_parameter({ full: 'File', minimal: 'f' })
 * @param {{full: string, minimal: string}} opts
 * @returns {AliasRule}
 */
function match_parameter(opts) {
  let s = opts.full;
  const ret = [opts.full];

  while (s.length > opts.minimal.length) {
    s = s.substring(0, s.length - 1);
    ret.push(s);
  }

  // -(F|Fi|Fil|File)
  const regex = `-(${ret.toReversed().join('|')})`;

  return alias(widen_dash(regex, { insensitive: true }), `-${opts.full}`);
}
