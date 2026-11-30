# Execute pelo PowerShell na pasta extraida: .\INICIAR-WINDOWS.ps1
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
if (-not (Test-Path '.env')) {
    Copy-Item '.env.example' '.env'
    Write-Host 'Arquivo .env criado com valores de desenvolvimento local.' -ForegroundColor Yellow
    Write-Host 'Confira a senha se este computador ja tiver um volume antigo do IRSocial.' -ForegroundColor Yellow
}
Write-Host 'Validando o Docker Compose...'
docker compose config --quiet
if ($LASTEXITCODE -ne 0) { throw 'Configuracao Docker Compose invalida; veja as mensagens acima.' }
Write-Host 'Iniciando banco, site e sincronizacao da Receita...'
docker compose up --build -d
if ($LASTEXITCODE -ne 0) { throw 'Erro ao iniciar. Execute: docker compose logs --tail=100 app' }
docker compose ps
Write-Host 'Abra http://localhost:8080/transparencia (ou a porta APP_PORT definida no .env).'
Write-Host 'Os relatorios ainda podem estar sendo baixados em segundo plano.'
Write-Host 'Acompanhe: docker compose logs -f receita-sync'
