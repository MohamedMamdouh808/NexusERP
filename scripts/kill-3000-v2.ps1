$conn = Get-NetTCPConnection -State Listen | Where-Object { $_.LocalPort -eq 3000 }
if ($conn) {
    Stop-Process -Id $conn.OwningProcess -Force -ErrorAction SilentlyContinue
    Write-Output "Killed PID $($conn.OwningProcess)"
} else {
    Write-Output "Nothing on port 3000"
}
