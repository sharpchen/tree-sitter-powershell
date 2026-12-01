(command
  name: (command_name
    (generic_token) @_cmd)
  . ; first argument since -TypeDefinition has Position=0
  [
    (verbatim_string)
    (verbatim_here_string)
  ] @injection.content
  (#match? @_cmd "\\c^Add-Type$")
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
  (#match? @_cmd "\\c^Add-Type$")
  ; the minimum match to -TypeDefinition is -t
  (#match? @_param "\\c^-T(ypeDefinition)?$")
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
  (#match? @_cmd "\\c^Add-Type$")
  ; the minimum match to -MemberDefinition is -m
  (#match? @_param "\\c^-M(emberDefinition)?$")
  ; exclude quotes @".."@
  (#offset! @injection.content 0 2 0 -2)
  (#set! injection.language "c_sharp"))
