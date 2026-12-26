# Checks a DEPLOYED MIRRO end to end, the way the evaluators will (the four eval endpoints, roles, concurrency)
# and measures the 2,000-object load. Usage (Windows PowerShell):
#   .\scripts\live-check.ps1 -Api https://mirro-api-947g.onrender.com -Sync https://mirro-sync-ep19.onrender.com -Web https://YOUR-WEB.onrender.com
# The first call can take a minute while free services wake up.
param(
  [Parameter(Mandatory = $true)][string]$Api,
  [Parameter(Mandatory = $true)][string]$Sync,
  [string]$Web = ""
)
$Api = $Api.TrimEnd('/'); $Sync = $Sync.TrimEnd('/'); $Web = $Web.TrimEnd('/')
$script:failed = 0
$script:total = 0

function Check($name, [scriptblock]$body) {
  $script:total++
  try {
    $note = & $body
    Write-Host ("PASS  " + $name + "  " + $note) -ForegroundColor Green
  } catch {
    $script:failed++
    Write-Host ("FAIL  " + $name + "  -> " + $_.Exception.Message) -ForegroundColor Red
  }
}
function StatusOf($err) {
  if ($err.Exception.Response) { return [int]$err.Exception.Response.StatusCode } else { return 0 }
}
function ExpectStatus($expected, [scriptblock]$call) {
  try { & $call | Out-Null; throw "expected HTTP $expected but the call succeeded" }
  catch {
    $code = StatusOf $_
    if ($code -ne $expected) { throw "expected HTTP $expected, got $code ($($_.Exception.Message))" }
    return "(HTTP $expected as expected)"
  }
}
function Headers($token) { return @{ Authorization = "Bearer $token" } }
function DecodeJwt($t) {
  $p = $t.Split('.')[1].Replace('-', '+').Replace('_', '/')
  switch ($p.Length % 4) { 2 { $p += '==' } 3 { $p += '=' } }
  return [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($p)) | ConvertFrom-Json
}

Write-Host "Waking up the services (this can take up to a minute)..." -ForegroundColor Yellow
Check "API health" { (Invoke-RestMethod "$Api/api/health" -TimeoutSec 150 | ConvertTo-Json -Compress) }
Check "Sync server health" { (Invoke-RestMethod "$Sync/health" -TimeoutSec 150 | ConvertTo-Json -Compress) }

$s = $null
Check "POST /api/eval/session returns board and 4 tokens" {
  $script:s = Invoke-RestMethod -Method Post -Uri "$Api/api/eval/session" -TimeoutSec 120
  foreach ($k in "board_id", "owner_token", "editor_token", "commenter_token", "viewer_token") { if (-not $script:s.$k) { throw "missing $k" } }
  "board_id=" + $script:s.board_id
}
if (-not $s) { Write-Host "Cannot continue without a session. Is EVAL_ENABLED=true on mirro-api?" -ForegroundColor Red; exit 1 }
$board = $s.board_id
$objects = "$Api/api/boards/$board/objects"
$created = $null

Check "POST object as editor returns an id" {
  $r = Invoke-RestMethod -Method Post -Uri $objects -Headers (Headers $s.editor_token) -ContentType "application/json" `
    -Body '{"type":"sticky","x":100,"y":100,"w":160,"h":160,"text":"hello"}'
  $script:created = $r.id
  if (-not $r.id) { throw "no id" }
  "id=" + $r.id
}
Check "GET objects as viewer shows the new sticky" {
  $r = Invoke-RestMethod -Uri $objects -Headers (Headers $s.viewer_token)
  $o = $r.objects | Where-Object { $_.id -eq $script:created }
  if (-not $o -or $o.text -ne "hello" -or $o.type -ne "sticky") { throw "object not found or wrong" }
  "(" + $r.objects.Count + " object)"
}
Check "PATCH changes the object and GET sees it" {
  Invoke-RestMethod -Method Patch -Uri "$objects/$($script:created)" -Headers (Headers $s.editor_token) -ContentType "application/json" -Body '{"x":400,"text":"moved"}' | Out-Null
  $o = (Invoke-RestMethod -Uri $objects -Headers (Headers $s.owner_token)).objects | Where-Object { $_.id -eq $script:created }
  if ($o.x -ne 400 -or $o.text -ne "moved") { throw "patch not visible" }
  "x=400"
}
Check "Viewer cannot create (403)" { ExpectStatus 403 { Invoke-RestMethod -Method Post -Uri $objects -Headers (Headers $s.viewer_token) -ContentType "application/json" -Body '{"type":"sticky","text":"no"}' } }
Check "Commenter cannot patch (403)" { ExpectStatus 403 { Invoke-RestMethod -Method Patch -Uri "$objects/$($script:created)" -Headers (Headers $s.commenter_token) -ContentType "application/json" -Body '{"x":1}' } }
Check "No token is rejected (401)" { ExpectStatus 401 { Invoke-RestMethod -Uri $objects } }
Check "Bad type is rejected (400)" { ExpectStatus 400 { Invoke-RestMethod -Method Post -Uri $objects -Headers (Headers $s.editor_token) -ContentType "application/json" -Body '{"type":"banana"}' } }

Check "20 parallel creates all succeed and none are lost" {
  $jobs = 1..20 | ForEach-Object {
    Start-Job -ArgumentList $objects, $s.editor_token, $_ -ScriptBlock {
      param($url, $token, $n)
      Invoke-RestMethod -Method Post -Uri $url -Headers @{ Authorization = "Bearer $token" } -ContentType "application/json" -Body ("{`"type`":`"sticky`",`"x`":$n,`"y`":0,`"text`":`"p$n`"}") | Out-Null
    }
  }
  $jobs | Wait-Job -Timeout 120 | Out-Null
  $jobs | Remove-Job -Force
  $count = (Invoke-RestMethod -Uri $objects -Headers (Headers $s.owner_token)).objects.Count
  if ($count -ne 21) { throw "expected 21 objects, found $count" }
  "(21 objects)"
}

Check "Save a version (sync service, editor)" {
  $v = Invoke-RestMethod -Method Post -Uri "$Sync/boards/$board/versions" -Headers (Headers $s.editor_token) -ContentType "application/json" -Body '{"label":"live check"}'
  "id=" + $v.id
}

Check "Seed 2,000 objects and time the object list" {
  Invoke-RestMethod -Method Post -Uri "$Sync/boards/$board/dev/seed" -Headers (Headers $s.owner_token) -ContentType "application/json" -Body '{"count":2000}' | Out-Null
  $ms = [int](Measure-Command { $r = Invoke-RestMethod -Uri $objects -Headers (Headers $s.viewer_token) -TimeoutSec 60; $script:n = $r.objects.Count }).TotalMilliseconds
  if ($script:n -lt 2000) { throw "only $($script:n) objects" }
  "GET objects with $($script:n) objects took $ms ms (includes the internet round trip; call it twice, the first may be slower)"
}

Write-Host ""
Write-Host ("RESULT: " + ($script:total - $script:failed) + " of " + $script:total + " checks passed") -ForegroundColor Cyan

if ($Web) {
  $claims = DecodeJwt $s.owner_token
  $user = @{ id = $claims.sub; email = $claims.email; displayName = $claims.name } | ConvertTo-Json -Compress
  $snippet = "localStorage.setItem('mirro.session', JSON.stringify({token:'" + $s.owner_token + "',user:" + $user + "})); location.href='" + $Web + "/#/board/" + $board + "'; location.reload();"
  Write-Host ""
  Write-Host "BROWSER LOAD-TIME MEASUREMENT:" -ForegroundColor Yellow
  Write-Host "1. Open $Web in a NEW incognito window, press F12, open the Console tab."
  Write-Host "2. Paste the next line (it logs you in as the throw-away owner of the 2,000-object board) and press Enter:"
  Write-Host $snippet
  Write-Host "3. When the board opens, read the label at the bottom-left: 'loaded in ... ms'. Reload (F5) 3 times and note the numbers."
}
if ($script:failed -gt 0) { exit 1 }
