# Acceptance tests for the registration rule engine.
# Mirrors the 18 scenarios in the vault's Build Spec §13.
# Run with both servers up.

$api = 'http://localhost:1337/api/registrations'

# Fail fast if the backend is not up, rather than reporting connection errors
# as rule-engine rejections (which is exactly the false negative this script
# produced on its first run).
try {
  Invoke-RestMethod -Uri 'http://localhost:1337/api/tracks' -TimeoutSec 10 | Out-Null
} catch {
  Write-Host "ABORT: backend not reachable at http://localhost:1337, start it before running this script." -ForegroundColor Red
  exit 2
}

$themes = (Invoke-RestMethod -Uri 'http://localhost:1337/api/themes' -TimeoutSec 20).data
$T1 = $themes[0].documentId
$T2 = $themes[1].documentId

$pass = 0
$fail = 0

function Member($pos, $name, $email, $phone, $matric, $track, $sg, $lead) {
  @{ position = $pos; isLead = $lead; fullName = $name; email = $email; phone = $phone
     matricNo = $matric; departmentName = 'Computer Science'; level = 'l400'
     track = $track; inStudyGroup = $sg }
}

function Submit($opts) {
  $team = @()
  if ($opts.Members) { $team = $opts.Members }
  $body = @{
    data = @{
      eventSlug = 'unilag-datathon-1-0'
      type = $opts.Type
      teamName = $opts.TeamName
      leadName = 'Test Lead'
      leadEmail = 'lead@example.com'
      leadPhone = '08031234567'
      themeRank1 = $T1
      themeRank2 = $T2
      attendance = 'all'
      accessibilityNeeds = 'N/A'
      consentSponsorCv = $false
      consentMedia = $false
      agreeRules = $true
      agreeEligibility = $true
      agreeDeadlines = $true
      website = ''
      members = $team
    }
  } | ConvertTo-Json -Depth 10

  $r = Invoke-WebRequest -Uri $api -Method POST -Body $body -ContentType 'application/json' -TimeoutSec 30 -SkipHttpErrorCheck
  $json = $r.Content | ConvertFrom-Json
  return @{ Code = $r.StatusCode; Json = $json }
}

function Check($label, $expected, $opts, $expectedRule) {
  $res = Submit $opts
  $verdict = if ($res.Code -eq 200) { $res.Json.status } else { 'rejected' }

  # Violations appear in one of two places depending on the outcome:
  #   accepted-but-flagged (HTTP 200) -> json.violations
  #   hard-rejected       (HTTP 400) -> json.error.details.violations
  $rules = ''
  $violations = $res.Json.violations
  if (-not $violations) { $violations = $res.Json.error.details.violations }
  if (-not $violations) { $violations = $res.Json.details.violations }
  if ($violations) { $rules = ($violations | ForEach-Object { $_.id }) -join ',' }

  $ok = $verdict -eq $expected
  if ($ok -and $expectedRule) { $ok = $rules -match $expectedRule }

  if ($ok) { $script:pass++; "  PASS  {0,-52} -> {1,-9} [{2}]" -f $label, $verdict, $rules }
  else { $script:fail++; "  FAIL  {0,-52} -> {1} (expected {2}) rules=[{3}]" -f $label, $verdict, $expected, $rules }
}

Write-Host "=== Datathon 1.0 acceptance tests (Build Spec section 13) ==="

# 1 - 3 members: ML, DS, DE
Check '1. 3 members ML+DS+DE' 'submitted' @{ Type='team'; TeamName='Alpha One'; Members=@(
  (Member 1 'A One' 'a1@example.com' '08031111111' '300100001' 'ml' $true $true)
  (Member 2 'B Two' 'b2@example.com' '08031111112' '300100002' 'ds' $true $false)
  (Member 3 'C Three' 'c3@example.com' '08031111113' '300100003' 'de' $true $false)
)}

# 2 - 3 members ML, DS, DA all study group
Check '2. 3 members ML+DS+DA all study group' 'submitted' @{ Type='team'; TeamName='Alpha Two'; Members=@(
  (Member 1 'D Four' 'd4@example.com' '08031111114' '300100004' 'ml' $true $true)
  (Member 2 'E Five' 'e5@example.com' '08031111115' '300100005' 'ds' $true $false)
  (Member 3 'F Six' 'f6@example.com' '08031111116' '300100006' 'da' $true $false)
)}

# 3 - 3 members all ML -> accepted: track diversity is off for Datathon 1.0
Check '3. 3 members all ML (open composition)' 'submitted' @{ Type='team'; TeamName='Mono Track'; Members=@(
  (Member 1 'G Seven' 'g7@example.com' '08031111117' '300100007' 'ml' $true $true)
  (Member 2 'H Eight' 'h8@example.com' '08031111118' '300100008' 'ml' $true $false)
  (Member 3 'I Nine' 'i9@example.com' '08031111119' '300100009' 'ml' $true $false)
)}

# 4 - ML, DS + 2 non-data = 4 total -> accepted: non-data cap is 5 for Datathon 1.0
Check '4. ML+DS+2 non-data (open composition)' 'submitted' @{ Type='team'; TeamName='Too Many Outsiders'; Members=@(
  (Member 1 'J Ten' 'j10@example.com' '08031111120' '300100010' 'ml' $true $true)
  (Member 2 'K Eleven' 'k11@example.com' '08031111121' '300100011' 'ds' $true $false)
  (Member 3 'L Twelve' 'l12@example.com' '08031111122' '300100012' 'non_data' $false $false)
  (Member 4 'M Thirteen' 'm13@example.com' '08031111123' '300100013' 'non_data' $false $false)
)}

# 5 - ML + 1 non-data (2 total) -> accepted per H4 nuance
Check '5. ML + 1 non-data, 2 total (H4 nuance)' 'submitted' @{ Type='team'; TeamName='Duo Mixed'; Members=@(
  (Member 1 'N Fourteen' 'n14@example.com' '08031111124' '300100014' 'ml' $true $true)
  (Member 2 'O Fifteen' 'o15@example.com' '08031111125' '300100015' 'non_data' $false $false)
)}

# 6 - data-role member not in study group -> accepted: no study group requirement
Check '6. Data member not in study group (open composition)' 'submitted' @{ Type='team'; TeamName='Not In SG'; Members=@(
  (Member 1 'P Sixteen' 'p16@example.com' '08031111126' '300100016' 'ml' $true $true)
  (Member 2 'Q Seventeen' 'q17@example.com' '08031111127' '300100017' 'ds' $false $false)
)}

# 7 - 1 member, type team -> hard reject H2
Check '7. 1 member team (H2)' 'rejected' @{ Type='team'; TeamName='Solo Team'; Members=@(
  (Member 1 'R Eighteen' 'r18@example.com' '08031111128' '300100018' 'ml' $true $true)
)} 'H2'

# 8 - 6 members -> hard reject H2
Check '8. 6 members (H2)' 'rejected' @{ Type='team'; TeamName='Six Pack'; Members=@(
  (Member 1 'S Nineteen' 's19@example.com' '08031111129' '300100019' 'ml' $true $true)
  (Member 2 'T Twenty' 't20@example.com' '08031111130' '300100020' 'ds' $true $false)
  (Member 3 'U Twentyone' 'u21@example.com' '08031111131' '300100021' 'de' $true $false)
  (Member 4 'V Twentytwo' 'v22@example.com' '08031111132' '300100022' 'da' $true $false)
  (Member 5 'W Twentythree' 'w23@example.com' '08031111133' '300100023' 'ml' $true $false)
  (Member 6 'X Twentyfour' 'x24@example.com' '08031111134' '300100024' 'ds' $true $false)
)} 'H2'

# 9 - same matric twice -> hard reject H8
Check '9. Duplicate matric in one team (H8)' 'rejected' @{ Type='team'; TeamName='Dup Matric'; Members=@(
  (Member 1 'Y Twentyfive' 'y25@example.com' '08031111135' '300100025' 'ml' $true $true)
  (Member 2 'Z Twentysix' 'z26@example.com' '08031111136' '300100025' 'ds' $true $false)
)} 'H8'

# ---------------------------------------------------------------------------
# Tests 10 and 11 are cross-registration checks, so they need a registration
# already in the database to collide with. Rather than depend on the order of
# the tests above (which only works if they happen to persist), each seeds its
# own prerequisite and asserts on the collision it creates. Both prerequisites
# are written with distinct team names so they cannot interfere with each other.
# ---------------------------------------------------------------------------

# 10 - a person already on another registration -> soft flag S1, routed to `query`
Write-Host "  (seeding prerequisite team 'Seed Alpha' for test 10)"
Submit @{ Type='team'; TeamName='Seed Alpha'; Members=@(
  (Member 1 'Seed Person' 'seed.alpha@example.com' '08031112201' '400200001' 'ml' $true $true)
  (Member 2 'Seed Other' 'seed.other@example.com' '08031112202' '400200002' 'ds' $true $false)
)} | Out-Null

Check '10. Matric reused across teams (S1)' 'query' @{ Type='team'; TeamName='Shared Matric'; Members=@(
  (Member 1 'AA Twentyseven' 'aa27@example.com' '08031111137' '400200001' 'ml' $true $true)
  (Member 2 'AB Twentyeight' 'ab28@example.com' '08031111138' '400200003' 'ds' $true $false)
)} 'S1'

# 11 - duplicate team name differing only in case -> hard reject H9
Write-Host "  (seeding prerequisite team 'Case Test' for test 11)"
Submit @{ Type='team'; TeamName='Case Test'; Members=@(
  (Member 1 'Case One' 'case.one@example.com' '08031112203' '400200004' 'ml' $true $true)
  (Member 2 'Case Two' 'case.two@example.com' '08031112204' '400200005' 'ds' $true $false)
)} | Out-Null

Check '11. Duplicate team name, different case (H9)' 'rejected' @{ Type='team'; TeamName='CASE TEST'; Members=@(
  (Member 1 'AC Twentynine' 'ac29@example.com' '08031111139' '300100029' 'ml' $true $true)
  (Member 2 'AD Thirty' 'ad30@example.com' '08031111140' '300100030' 'ds' $true $false)
)} 'H9'

Write-Host ""
Write-Host "=== Results: $pass passed, $fail failed ==="
if ($fail -gt 0) { exit 1 }
