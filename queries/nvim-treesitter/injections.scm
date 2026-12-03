(command
  name: (command_name
    (generic_token) @_cmd)
  . ; first argument since -TypeDefinition has Position=0
  [
    (verbatim_string)
    (verbatim_here_string)
  ] @injection.content
  (#vim-match? @_cmd "\\c^Add-Type$")
  ; exclude quotes @".."@
  (#offset! @injection.content 0 2 0 -2)
  (#set! injection.language "c_sharp"))

(command
  name: (command_name
    (generic_token) @_cmd)
  parameter: (command_parameter) @_param
  . ; first argument after -TypeDefinition
  [
    (verbatim_string)
    (verbatim_here_string)
  ] @injection.content
  (#vim-match? @_cmd "\\c^Add-Type$")
  ; the minimum match to -TypeDefinition is -t
  (#vim-match? @_param
    "\\c^-(T|Ty|Typ|Type|TypeD|TypeDe|TypeDef|TypeDefi|TypeDefin|TypeDefini|TypeDefinit|TypeDefiniti|TypeDefinitio|TypeDefinition)$")
  ; exclude quotes @".."@
  (#offset! @injection.content 0 2 0 -2)
  (#set! injection.language "c_sharp"))

(command
  name: (command_name
    (generic_token) @_cmd)
  parameter: (command_parameter) @_param
  . ; first argument after -MemberDefinition
  [
    (verbatim_string)
    (verbatim_here_string)
  ] @injection.content
  (#vim-match? @_cmd "\\c^Add-Type$")
  ; the minimum match to -MemberDefinition is -m
  (#vim-match? @_param
    "\\c^-(M|Me|Mem|Memb|Membe|Member|MemberD|MemberDe|MemberDef|MemberDefi|MemberDefin|MemberDefini|MemberDefinit|MemberDefiniti|MemberDefinitio|MemberDefinition)$")
  ; exclude quotes @".."@
  (#offset! @injection.content 0 2 0 -2)
  (#set! injection.language "c_sharp"))

(binary_expression
  operator: [
    "-replace"
    "-creplace"
    "-ireplace"
  ]
  .
  (array_literal
    .
    (verbatim_string) @injection.content)
  (#offset! @injection.content 0 1 0 -1)
  (#set! injection.language "regex"))

(binary_expression
  operator: [
    "-match"
    "-notmatch"
    "-cmatch"
    "-cnotmatch"
    "-imatch"
    "-inotmatch"
  ]
  .
  (verbatim_string) @injection.content
  (#offset! @injection.content 0 1 0 -1)
  (#set! injection.language "regex"))

; split with one arg
(binary_expression
  operator: [
    "-split"
    "-isplit"
    "-csplit"
  ]
  .
  (verbatim_string) @injection.content
  (#offset! @injection.content 0 1 0 -1)
  (#set! injection.language "regex"))

; split with two arg
(binary_expression
  operator: [
    "-split"
    "-isplit"
    "-csplit"
  ]
  .
  (array_literal
    .
    (verbatim_string) @injection.content)
  (#offset! @injection.content 0 1 0 -1)
  (#set! injection.language "regex"))

; TODO: inject regex only when 1) there's exist three elements in array_literal
; 2) and the third element contains not "SimpleMatch" option
; note that the split options follows the same matching rule like command parameter
; also word boundary atom \< and \> doesn't seem to work in #not-vim-match?
