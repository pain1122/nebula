$ErrorActionPreference = 'Stop'
$taskRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
if ((Get-Location).Path -ne $taskRoot) { throw 'Run from the Checkupino project root.' }
$taskArguments = @(
    'run', '--rm', '--pull', 'never', '--network', 'none', '--read-only', '--init', '--user', '33:33',
    '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges:true',
    '--memory', '512m', '--memory-swap', '512m', '--cpus', '1', '--pids-limit', '32',
    '--tmpfs', '/tmp:rw,noexec,nosuid,nodev,size=96m,mode=1777',
    '--tmpfs', '/var/www/bootstrap/cache:rw,noexec,nosuid,nodev,size=8m,mode=0700,uid=33,gid=33',
    '--workdir', '/var/www',
    '--env', 'APP_ENV=testing', '--env', 'APP_DEBUG=false', '--env', 'ARTICLE_ADMIN_ENABLED=false',
    '--env', 'DB_CONNECTION=sqlite', '--env', 'DB_DATABASE=:memory:', '--env', 'DB_URL=', '--env', 'DB_SOCKET=',
    '--env', 'CACHE_STORE=array', '--env', 'SESSION_DRIVER=array', '--env', 'MAIL_MAILER=array', '--env', 'LOG_CHANNEL=null',
    '--env', 'MEDICAL_SCAN_ENABLED=false', '--env', 'MEDICAL_STORAGE_DRIVER=local', '--env', 'BCRYPT_ROUNDS=4',
    '--env', 'LARAVEL_STORAGE_PATH=/tmp/checkupino-article-source',
    '--env', 'APP_CONFIG_CACHE=/tmp/checkupino-article-source/config.php',
    '--env', 'APP_ROUTES_CACHE=/tmp/checkupino-article-source/routes.php',
    '--env', 'VIEW_COMPILED_PATH=/tmp/checkupino-article-source/framework/views'
)
# Explicit source mounts exclude .env, raw WordPress exports, live storage and old caches.
foreach ($taskPath in @('app', 'config', 'database', 'routes', 'tests', 'vendor', 'composer.json', 'phpunit.xml', 'bootstrap/app.php', 'bootstrap/providers.php')) {
    $taskSource = (Resolve-Path (Join-Path $taskRoot $taskPath)).Path
    $taskArguments += @('--mount', "type=bind,source=$taskSource,target=/var/www/$taskPath,readonly")
}
$taskArguments += @(
    'sha256:18eb9257e28f6dc11d59abba7691fe37b1d334a2429ce2be3b5cfb7b1a09f746', 'sh', '-c',
    'mkdir -p /tmp/checkupino-article-source/framework/cache /tmp/checkupino-article-source/framework/views /tmp/checkupino-article-source/framework/sessions /tmp/checkupino-article-source/logs; touch /tmp/checkupino-article-source/empty.environment; exec php vendor/bin/phpunit --do-not-cache-result tests/Unit/Content/ArticleBodyPolicyTest.php tests/Unit/Content/ArticleContentTest.php tests/Unit/Content/WordPressTextPreviewTest.php tests/Feature/Api/ArticleDraftWriteTest.php tests/Feature/Api/ArticleAdministrationReadTest.php tests/Feature/Api/PatientArticleReadTest.php'
)
& docker @taskArguments
if ($LASTEXITCODE -ne 0) { throw 'Isolated article body/reader source gate failed; no live project operation.' }
Write-Host 'PASS: article body/JSON limits, draft/history/readers and lower-write compatibility; isolated SQLite only.'
