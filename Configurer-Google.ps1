# Fenetre Windows locale : aucune valeur dans les arguments, le terminal ou les journaux.
Add-Type -AssemblyName System.Windows.Forms
$form = New-Object Windows.Forms.Form
$form.Text = 'QemWork Market V1 - Google et Gmail'
$form.ClientSize = New-Object Drawing.Size(540,370)
$form.StartPosition = 'CenterScreen'
$form.FormBorderStyle = 'FixedDialog'
$form.MaximizeBox = $false
function Add-QemControl($type,$label,$top) {
    $item = New-Object "Windows.Forms.$type"
    $item.Text = $label
    $item.SetBounds(18,$top,504,25)
    $form.Controls.Add($item)
    return $item
}
$null = Add-QemControl Label 'Redirection Web : http://127.0.0.1:3100/auth/callback' 12
$fields = [ordered]@{}
$y = 42
foreach ($key in 'GOOGLE_CLIENT_ID','GOOGLE_CLIENT_SECRET','GMAIL_USER','GMAIL_APP_PASSWORD') {
    $null = Add-QemControl Label $key $y
    $box = Add-QemControl TextBox '' ($y+20)
    $box.UseSystemPasswordChar = $true
    $fields[$key] = $box
    $y += 55
}
$null = Add-QemControl Label 'Mot de passe application uniquement. Aucun courriel ne sera envoye.' 265
$save = Add-QemControl Button 'Verifier Gmail et enregistrer dans .env' 295
$status = Add-QemControl Label '' 330
$save.Add_Click({
    $save.Enabled = $false
    $status.Text = 'Verification en cours...'
    $form.Refresh()
    try {
        $data = @{}
        foreach ($key in $fields.Keys) { $data[$key] = $fields[$key].Text }
        $data | ConvertTo-Json -Compress | & "$PSScriptRoot\.tools\node\node.exe" "$PSScriptRoot\backend\configure-google.mjs"
        switch ($LASTEXITCODE) {
            0 { $status.Text = 'Gmail valide. Redemarrer le site puis tester Google.'; $fields.Values | ForEach-Object { $_.Clear() } }
            2 { $status.Text = 'Verifier le format des quatre champs.' }
            3 { $status.Text = 'Connexion Gmail impossible. Verifier le reseau et le mot de passe application.' }
            default { $status.Text = 'Echec de la configuration locale.' }
        }
    } finally { $save.Enabled = $true }
})
if ($args -notcontains '-Check') { [void]$form.ShowDialog() }
$form.Dispose()
