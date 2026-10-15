/**
 * @file Powershell grammar for tree-sitter
 * @author sharpchen <rui.chen.sharp@gmail.com>
 * @license MIT
 */

/// <reference types="tree-sitter-cli/dsl" />
// @ts-check

// see: https://learn.microsoft.com/en-us/powershell/scripting/lang-spec/chapter-15?view=powershell-7.6#b110-simple-names
// for bare tokens like unquoted strings
const simpleNamePattern = /[\p{L}\p{Nd}_]+/u;
const firstIdentifierCharPattern = /[\p{L}_]/u;

// first char of command parameter, e.g. -?
const firstCommandParameterCharPattern = '[\\p{L}\\p{Nd}_?]';
const restCommandParameterCharPattern = '';

// https://learn.microsoft.com/en-us/powershell/module/microsoft.powershell.core/about/about_type_accelerators
const TYPE_ACCELERATORS = [
  'adsi',
  'adsisearcher',
  'Alias',
  'AllowEmptyCollection',
  'AllowEmptyString',
  'AllowNull',
  'ArgumentCompleter',
  'ArgumentCompletions',
  'array',
  'bigint',
  'bool',
  'byte',
  'char',
  'cimclass',
  'cimconverter',
  'ciminstance',
  'CimSession',
  'cimtype',
  'CmdletBinding',
  'cultureinfo',
  'datetime',
  'decimal',
  'double',
  'DscLocalConfigurationManager',
  'DscProperty',
  'DscResource',
  'ExperimentAction',
  'Experimental',
  'ExperimentalFeature',
  'float',
  'guid',
  'hashtable',
  'initialsessionstate',
  'int',
  'int16',
  'int32',
  'int64',
  'ipaddress',
  'IPEndpoint',
  'long',
  'mailaddress',
  'NoRunspaceAffinity',
  'NullString',
  'ObjectSecurity',
  'ordered',
  'OutputType',
  'Parameter',
  'PhysicalAddress',
  'powershell',
  'psaliasproperty',
  'pscredential',
  'pscustomobject',
  'PSDefaultValue',
  'pslistmodifier',
  'psmoduleinfo',
  'psnoteproperty',
  'psobject',
  'psprimitivedictionary',
  'pspropertyexpression',
  'psscriptmethod',
  'psscriptproperty',
  'PSTypeNameAttribute',
  'psvariable',
  'psvariableproperty',
  'ref',
  'regex',
  'runspace',
  'runspacefactory',
  'sbyte',
  'scriptblock',
  'securestring',
  'semver',
  'short',
  'single',
  'string',
  'SupportsWildcards',
  'switch',
  'timespan',
  'type',
  'uint',
  'uint16',
  'uint32',
  'uint64',
  'ulong',
  'uri',
  'ushort',
  'ValidateCount',
  'ValidateDrive',
  'ValidateLength',
  'ValidateNotNull',
  'ValidateNotNullOrEmpty',
  'ValidateNotNullOrWhiteSpace',
  'ValidatePattern',
  'ValidateRange',
  'ValidateScript',
  'ValidateSet',
  'ValidateTrustedData',
  'ValidateUserDrive',
  'version',
  'void',
  'WildcardPattern',
  'wmi',
  'wmiclass',
  'wmisearcher',
  'X500DistinguishedName',
  'X509Certificate',
  'xml',
];

export default grammar({
  name: 'powershell',

  conflicts: $ => [
    [$._type_identifier, $.qualified_type_identifier],
    [$.qualified_type_identifier],
    [$.type_accelerator_literal, $._type_identifier],
  ],

  supertypes: $ => [$.type, $.expression],

  rules: {
    source_file: $ => repeat($.expression),

    // _statement: _ => '',

    identifier: $ => simpleNamePattern,

    expression: $ => choice($.type),
    // if_expression: $ => '',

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
    type_argument_count_specifier: $ => token.immediate(seq('`', /[1-9]\d*/)),

    type_argument_list: $ =>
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
        $.type_accelerator_identifier,
      ),

    // NOTE: case-insensitivity come from regex which has lower precedence than literal string rule
    // so we need higher precedence here, otherwise normal identifier would be selected by the parser
    type_accelerator_identifier: $ =>
      token(prec(1, choice(...TYPE_ACCELERATORS.map(iword)))),

    type_accelerator_literal: $ => seq('[', $.type_accelerator_identifier, ']'),

    base_type_literal: $ =>
      seq(
        '[',
        choice($._type_identifier, $.assembly_qualified_type_identifier),
        ']',
      ),

    // NOTE: this is super type
    // type name with surrounding []
    type: $ =>
      choice(
        $.base_type_literal,
        $.array_type_literal,
        $.type_accelerator_literal,
      ),

    array_rank_specifier: $ => seq('[', repeat(','), ']'),

    // NOTE: this is recursive
    array_type_identifier: $ =>
      seq(
        field('element_type', $._type_identifier),
        field('rank', $.array_rank_specifier),
      ),

    array_type_literal: $ => prec(1, seq('[', $.array_type_identifier, ']')),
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
function iword(word) {
  return new RustRegex(`(?i)${word}`);
}
