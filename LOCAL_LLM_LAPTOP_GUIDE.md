# Run the Lab Bee local AI on your own PC (4 GB laptop or RTX 5090)

This guide turns a PC with an NVIDIA card into an AI server and connects Lab Bee to it. No Lab Bee code changes are needed, only one setting: `LOCAL_LLM_URL`.

**Using the RTX 5090 PC (Ubuntu)?** Go straight to [Part 4](#part-4-the-rtx-5090-pc-ubuntu-first-for-dev-then-for-live-lab-bee). It says which earlier steps to use.

Related documents: [LOCAL_LLM_SERVER_GUIDE.md](LOCAL_LLM_SERVER_GUIDE.md) covers the small model that ran on the Lab Bee server until 28 Dec 2026 (removed), and [LOCAL_AI_PROGRESS.md](LOCAL_AI_PROGRESS.md) covers overall status.

> **Status, 30 December 2026: live Lab Bee uses the AI PC** (RTX 5090, Qwen3.8-27B) through the tunnel of step 22. Steps 16 to 24 are done; the laptop is not connected. For daily checks and changes, see [Live: daily use and changes](#live-daily-use-and-changes).

**Already set up?** Go to [Start it again (daily use)](#start-it-again-daily-use).

**The machines.** Every step says which one to use.

| Name in this guide | What it is |
|---|---|
| **GPU PC** | The laptop with the 4 GB RTX card. It runs the model. |
| **AI PC** | The PC with the RTX 5090, running Ubuntu. It runs a larger, better model (Part 4). |
| **DEV PC** | The PC where you develop Lab Bee (`d:\Lab_Bee_React`). |
| **SERVER** | srv560733 (62.72.59.80), the live Lab Bee. |

**The plan:**

| Part | What you get | Do it when |
|---|---|---|
| 1. Set up the GPU PC (steps 1–7) | The model answers on the GPU PC itself | First |
| 2. Connect the DEV PC (steps 8–10) | Dev Lab Bee uses the GPU PC over the office network | After part 1 works |
| 3. Connect live Lab Bee (steps 11–15) | labbee.beanalytic.com uses the GPU PC through an SSH tunnel | Only when you are happy with part 2 |
| 4. The RTX 5090 PC on Ubuntu (steps 16–24) | A better model on the 5090: first for dev, with a full test of the enquiry flow, then for the live site | Any time; Parts 1 to 3 are not needed first |

```
Part 2:  Browser -> Dev Lab Bee (DEV PC) --office network--> GPU PC :8081 (llama-server)

Part 3:  Browser -> Lab Bee (SERVER) -> 127.0.0.1:8082 ==SSH tunnel==> GPU PC :8081
                                                        (opened by the GPU PC, so the
                                                         office router needs no change)
```

---

## Choices made, and why

| Choice | Reason |
|---|---|
| **Keep Windows** on the GPU PC | Good enough for a trial, with no reinstall. This guide assumes Windows 11. |
| **llama-server** (llama.cpp), not Ollama | Lab Bee's email comparison calls `/props` and `/tokenize`, which are llama-server addresses. |
| **Qwen3.5-4B**, Q4_K_M | About the largest good model that fits a 4 GB card. Apache-2.0 licence, so commercial use is allowed. |
| **16,384 token context** | An average email needs about 7,000 tokens, plus the answer. |
| **Thinking turned off** | Much faster answers, and Lab Bee expects direct answers. |

**Expected video memory (calculated, not yet measured on your card):**

| Part | Size |
|---|---|
| Model file | about 2.55 GiB |
| 16k context, stored at 8 bits | about 0.3 GiB |
| Working memory | about 0.3 GiB |
| **Total** | **about 3.2 GiB of 4 GiB** |

It fits, but tightly. If something else is using the card, llama-server moves part of the model to normal RAM. It still works, only slower.

**Expected speed:** roughly 20–45 tokens/s writing, depending on the card. This is an estimate. The SERVER's model was measured at 17 tokens/s, and it is a smaller model (1.7B). You will measure the real speed in step 6.

---

# Part 1: set up the GPU PC

Do all of Part 1 **on the GPU PC**. Use **PowerShell**. Where a step says *Administrator*, right-click Start and choose "Terminal (Admin)".

## 1. Check the machine

```powershell
nvidia-smi
Get-PSDrive C | Select-Object @{n='FreeGB';e={[math]::Round($_.Free/1GB)}}
[math]::Round((Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory/1GB)
```

| Check | Needed |
|---|---|
| `nvidia-smi` shows the RTX card and about `4096MiB` | Yes. If the command is missing, install the driver from nvidia.com/drivers and restart. |
| "CUDA Version" at the top right of `nvidia-smi` | **12.4 or higher**. If it is lower, update the driver. |
| Free disk on C: | 10 GB or more |
| RAM | 8 GB works, 16 GB is better |

You do not need to install the CUDA toolkit. The download in step 3 includes the files it needs.

## 2. Keep it awake (Administrator)

A sleeping laptop means Ask Lab Bee shows "Offline". These commands stop sleep, and stop it sleeping when the lid closes, while it is on mains power:

```powershell
powercfg /change standby-timeout-ac 0
powercfg /change hibernate-timeout-ac 0
powercfg /setacvalueindex SCHEME_CURRENT SUB_BUTTONS LIDACTION 0
powercfg /setactive SCHEME_CURRENT
```

Also:
- Keep the charger connected. On battery the GPU slows down a lot.
- Leave space around the air vents. Keep the lid open if it gets hot.
- If the laptop maker's app has a battery limit (80%), turn it on.
- Set **Windows Update → Advanced options → Active hours** to your working hours.
- Customer text will pass through this machine, so turn on disk encryption (**Settings → Privacy & security → Device encryption** or BitLocker) and use a strong Windows password.

## 3. Download llama.cpp

This is release **b12977** (stable v1.1.1, 4 Dec 2026), CUDA 12.4 build. Two files, about 770 MB together.

```powershell
New-Item -ItemType Directory -Force C:\llm\bin, C:\llm\models, C:\llm\logs, C:\llm\download | Out-Null
cd C:\llm\download

curl.exe -L -O https://github.com/ggml-org/llama.cpp/releases/download/b12977/llama-b12977-bin-win-cuda-12.4-x64.zip
curl.exe -L -O https://github.com/ggml-org/llama.cpp/releases/download/b12977/cudart-llama-bin-win-cuda-12.4-x64.zip

Get-FileHash *.zip | Format-List Path, Hash
```

The hashes must match these (capital or small letters don't matter). **If one differs, stop** and download it again.

| File | SHA-256 |
|---|---|
| `llama-b12977-bin-win-cuda-12.4-x64.zip` | `0a95aeee1a1289fb88b982f40885d9a404a5d924d127c8f8b75e6242a24a9591` |
| `cudart-llama-bin-win-cuda-12.4-x64.zip` | `8c79a9b226de4b3cacfd1f83d24f962d0773be79f1e7b75c6af4ded7e32ae1d6` |

Unpack **both into the same folder**:

```powershell
Expand-Archive llama-b12977-bin-win-cuda-12.4-x64.zip C:\llm\bin -Force
Expand-Archive cudart-llama-bin-win-cuda-12.4-x64.zip C:\llm\bin -Force
Get-ChildItem C:\llm\bin -Recurse -Filter llama-server.exe | Select-Object FullName
C:\llm\bin\llama-server.exe --version
C:\llm\bin\llama-server.exe --list-devices
```

`--version` should show build 12977. `--list-devices` must show a **CUDA0** line with your RTX card. If it doesn't, see [Troubleshooting](#troubleshooting).

## 4. Download the model (2.74 GB)

```powershell
cd C:\llm\models
curl.exe -L -O https://huggingface.co/unsloth/Qwen3.5-4B-GGUF/resolve/main/Qwen3.5-4B-Q4_K_M.gguf
(Get-FileHash Qwen3.5-4B-Q4_K_M.gguf).Hash
```

It must be `00fe7986ff5f6b463e62455821146049db6f9313603938a70800d1fb69ef11a4`.

## 5. Create the start script

This creates `C:\llm\start-llm.ps1`. Paste the whole block:

```powershell
@'
# Lab Bee local model: starts llama-server and starts it again if it stops
$dir   = 'C:\llm'
$model = 'Qwen3.5-4B-Q4_K_M.gguf'
$bind  = '127.0.0.1'      # Part 2 (office network): '0.0.0.0'    Parts 1 and 3: '127.0.0.1'
$log   = "$dir\logs\llm.log"

$options = @(
  '-m', "$dir\models\$model",
  '--host', $bind, '--port', '8081',
  '-c', '16384', '--parallel', '1',
  '-fa', 'on', '--cache-type-k', 'q8_0', '--cache-type-v', 'q8_0',
  '-fitt', '256',
  '--jinja', '--reasoning', 'off',
  '--cache-ram', '1024',
  '--no-ui', '--no-slots', '--offline', '--cors-origins', 'localhost',
  '--log-file', $log
)

while ($true) {
  if (Test-Path $log) { Move-Item $log "$dir\logs\llm.previous.log" -Force }
  & "$dir\bin\llama-server.exe" @options
  Start-Sleep -Seconds 5
}
'@ | Set-Content C:\llm\start-llm.ps1 -Encoding utf8
```

| Option | Meaning |
|---|---|
| `--host 127.0.0.1` | Only this PC can reach the model. You change this in step 8. |
| `-c 16384` | Context in tokens: question + history + answer |
| `--parallel 1` | One answer at a time; others wait |
| `-fa on`, `--cache-type-k/v q8_0` | Store the context at 8 bits, which halves its memory |
| `-fitt 256` | Put as much of the model on the GPU as fits, leaving 256 MB free. The default leaves 1 GB, too much on a 4 GB card. |
| `--reasoning off` | No long "thinking" before the answer |
| `--cache-ram 1024` | Use at most 1 GB of RAM to remember past prompts (the default is 8 GB) |
| `--no-ui`, `--no-slots` | Turn off the built-in chat page, and a monitoring address that could expose prompts |
| `--offline` | The model program never goes online itself |
| `--cors-origins localhost` | Websites open in a browser cannot use the model |

## 6. Run it and measure

Start it, and leave this window open:

```powershell
powershell -ExecutionPolicy Bypass -File C:\llm\start-llm.ps1
```

Wait for `server is listening on http://127.0.0.1:8081`. Then, in a **second** PowerShell window:

```powershell
curl.exe -s http://127.0.0.1:8081/health                              # {"status":"ok"}
(Invoke-RestMethod http://127.0.0.1:8081/props).default_generation_settings.n_ctx     # 16384

$body = @{ messages = @(@{ role='user'; content='What is a damp heat test for electronic equipment? Answer in 5 sentences.' }); max_tokens = 300 } | ConvertTo-Json -Depth 5
$r = Invoke-RestMethod http://127.0.0.1:8081/v1/chat/completions -Method Post -ContentType 'application/json' -Body $body
$r.choices[0].message.content
$r.timings | Select-Object prompt_per_second, predicted_per_second

nvidia-smi
```

Write your numbers here:

| Measure | SERVER (Qwen3-1.7B, CPU) | GPU PC (Qwen3.5-4B) |
|---|---|---|
| Reading, `prompt_per_second` | 38 | 53.7 on a one-line question; 450 to 1,180 on new 1,100 to 1,900-token emails |
| Writing, `predicted_per_second` | 17 | 40.8 (33 to 39 on emails) |
| Video memory used (`nvidia-smi`) | none | 3,093 of 4,096 MiB (RTX 3050 Laptop) |

If writing is slower than about 15 tokens/s, part of the model is probably in normal RAM. Check the charger, close other programs that use the GPU, and restart the script.

Stop it with **Ctrl+C**, or by closing the first window.

## 7. Start it automatically

This starts the model, hidden, whenever **you log in** to the GPU PC. Run it as *Administrator*, from the same Windows account that will stay logged in:

```powershell
$a = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument '-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File C:\llm\start-llm.ps1'
$t = New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\$env:USERNAME"
$s = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName 'LabBee LLM' -Action $a -Trigger $t -Settings $s

Start-ScheduledTask 'LabBee LLM'
Start-Sleep 20
curl.exe -s http://127.0.0.1:8081/health
```

Locking the screen (Win+L) is fine; the model keeps running. After a restart, for example after a Windows update, **someone must log in once**.

**Commands you will use later:**

| What | Command (on the GPU PC) |
|---|---|
| Start | `Start-ScheduledTask 'LabBee LLM'` |
| Stop | `Stop-ScheduledTask 'LabBee LLM'; Get-Process llama-server -ErrorAction SilentlyContinue \| Stop-Process` |
| Restart (after editing the script) | Stop, then Start |
| Health | `curl.exe -s http://127.0.0.1:8081/health` |
| Log | `Get-Content C:\llm\logs\llm.log -Tail 40` |
| GPU use and temperature | `nvidia-smi` |

**Part 1 is done when** the health check says `ok` after you restart the GPU PC and log in.

---

# Part 2: connect dev Lab Bee

Both PCs must be on the same office network. Don't use guest Wi-Fi, which usually blocks PCs from reaching each other.

> **About safety in this part.** The model has no password here, because some of Lab Bee's calls to it don't send one. The firewall rule in step 8 is what protects it: only your DEV PC's address is let in. The text also travels unencrypted inside the office network, so do this only on a network you trust, never on public Wi-Fi.

## 8. Open the port, for the DEV PC only

> **Check the machine first.** 8a is on the DEV PC. 8b to 8d are all on the **GPU PC**. If `Test-Path C:\llm` says `False`, you are on the wrong one.

**8a. On the DEV PC:** its address is **`192.168.0.122`** (Wi-Fi, found on 14 Dec 2026). To check it again later, run the command below. Ignore the `172.x` address, which belongs to WSL.

```powershell
ipconfig | Select-String IPv4
```

**8b. On the GPU PC** (Administrator): find its own address, and write it down for step 9. It should also start with `192.168.0.`

```powershell
Test-Path C:\llm                       # must say True
ipconfig | Select-String IPv4
```

**8c. On the GPU PC** (Administrator): let in the DEV PC only. Do this *before* 8d, so that Windows doesn't ask its own firewall question:

```powershell
New-NetFirewallRule -DisplayName 'LabBee LLM (dev PC only)' -Direction Inbound -Action Allow `
  -Program 'C:\llm\bin\llama-server.exe' -Protocol TCP -LocalPort 8081 -RemoteAddress 192.168.0.122
```

**8d. On the GPU PC** (Administrator): let the model listen on the network, then restart it:

```powershell
(Get-Content C:\llm\start-llm.ps1) -replace "^\`$bind  = '127.0.0.1'", "`$bind  = '0.0.0.0'" | Set-Content C:\llm\start-llm.ps1 -Encoding utf8
Select-String '^\$bind' C:\llm\start-llm.ps1        # must show '0.0.0.0'

Stop-ScheduledTask 'LabBee LLM'; Get-Process llama-server -ErrorAction SilentlyContinue | Stop-Process
Start-ScheduledTask 'LabBee LLM'
Start-Sleep 20
curl.exe -s http://127.0.0.1:8081/health            # {"status":"ok"}
```

If Windows still shows a firewall question, **don't click Allow or Cancel without reading the firewall row in [Troubleshooting](#troubleshooting)**.

Office addresses can change. Ask whoever manages the router to reserve a fixed address for both PCs. If the DEV PC's address changes, run this on the GPU PC (Administrator) with the new one:

```powershell
Set-NetFirewallRule -DisplayName 'LabBee LLM (dev PC only)' -RemoteAddress 192.168.0.122
```

## 9. Point dev Lab Bee at the GPU PC

All of this is **on the DEV PC**. The GPU PC was at **`192.168.0.135`** on 14 Dec 2026; if 8b shows another address now, use that one. First test the connection:

```powershell
curl.exe -s http://192.168.0.135:8081/health          # {"status":"ok"}
```

Then add this line to `Backend/.env.development`:

```
LOCAL_LLM_URL=http://192.168.0.135:8081
```

No `/v1` and no quotes. Restart the backend: press Ctrl+C in its window and run `npm start` again. The setting is only read at start.

Don't commit `.env.development`.

## 10. Test in Lab Bee

1. **Ask Lab Bee (beta)**, `/ask_lab_bee`, as an Administration user:
   - the chip shows **Online · Qwen3.5-4B-Q4_K_M**;
   - ask a question: the answer appears word by word;
   - press **Stop** in the middle, then try **New chat**.
2. **Check the facts.** Ask five test questions you know the answers to. Small models write confidently and can still be wrong. In our trial, an even smaller Qwen3.5 (0.8B) described a damp heat test as a *blood test*. Never copy a clause, limit or duration from the chat without checking the standard.
3. **Watch the GPU PC** with `nvidia-smi -l 5` during a run. Above about 85 °C for long periods, improve the cooling.

**Part 2 is done when** the chat works. (The Claude vs Local AI page was removed on 2026-12-29.)

---

# Start it again (daily use)

Use this after a restart or shutdown, once Parts 1 and 2 are done. The downloads, firewall rule and `.env` changes don't need repeating. If you have done Part 3, the DEV PC connects differently: see [Dev after Part 3](#dev-after-part-3).

**1. GPU PC (first).** Connect the charger and log in to Windows. The model starts by itself (step 7). Wait about 20 seconds, then check:

```powershell
curl.exe -s http://127.0.0.1:8081/health            # {"status":"ok"}
```

If it doesn't say `ok`, start it and check again:

```powershell
Start-ScheduledTask 'LabBee LLM'
```

If it says the task doesn't exist, step 7 was not done. Do step 7, or run this and keep the window open:

```powershell
powershell -ExecutionPolicy Bypass -File C:\llm\start-llm.ps1
```

**2. DEV PC.** Check that it can reach the GPU PC:

```powershell
curl.exe -s http://192.168.0.135:8081/health         # {"status":"ok"}
```

Then start Lab Bee, backend and frontend together:

```powershell
cd d:\Lab_Bee_React
npm run dev
```

Ask Lab Bee should show **Online · Qwen3.5-4B-Q4_K_M**.

**To stop:** on the DEV PC, press Ctrl+C in the `npm run dev` window. On the GPU PC, use the Stop command in [step 7](#7-start-it-automatically).

**If the GPU PC says `ok` but the DEV PC can't connect,** an office address has probably changed. Run `ipconfig | Select-String IPv4` on both PCs:

| PC | Address on 15 Dec 2026 | If it changed |
|---|---|---|
| GPU PC | `192.168.0.135` | Update `LOCAL_LLM_URL` in `Backend/.env.development` and restart the backend (step 9) |
| DEV PC | `192.168.0.122` | Update the firewall rule on the GPU PC (last command in step 8) |

If neither changed, see [Troubleshooting](#troubleshooting).

---

# Part 3: connect live Lab Bee (optional)

The SERVER cannot reach into your office network, so the GPU PC opens an **SSH tunnel** to the SERVER and keeps it open. The result:
- nothing is opened on the office router;
- everything is encrypted;
- on the SERVER, the model appears at `127.0.0.1:8082`, which the internet cannot reach.

The SERVER's own small model was removed on 28 Dec 2026, so there is no model on the SERVER to go back to.

**Know this before you start:** when the GPU PC is off, asleep or without internet, live Ask Lab Bee shows **Offline**. The rest of Lab Bee is not affected.

## 11. Create a key on the GPU PC

**On the GPU PC**, in the Windows account that stays logged in, not as Administrator:

```powershell
New-Item -ItemType Directory -Force "$env:USERPROFILE\.ssh" | Out-Null
ssh-keygen -t ed25519 -f "$env:USERPROFILE\.ssh\labbee_tunnel" -C "labbee-gpu-tunnel"
#   press Enter twice (no passphrase, because it must connect without a person)

Get-Content "$env:USERPROFILE\.ssh\labbee_tunnel.pub"
```

Copy the line it prints (`ssh-ed25519 AAAA... labbee-gpu-tunnel`). That is the public key. Never copy or send the file without `.pub`.

## 12. Create a tunnel-only user on the SERVER

**On the SERVER** (`ssh root@62.72.59.80`). This user cannot log in or run commands. It can only offer port 8082 (GPU PC, the laptop) and 8084 (AI PC, the RTX 5090). Each PC has its own key, and each key works for its own port only.

```bash
ss -ltnp | grep -E '8082|8084'           # must print nothing
grep -rE "^(AllowUsers|AllowGroups)" /etc/ssh/sshd_config /etc/ssh/sshd_config.d/   # normally prints nothing; if not, add llmtunnel to that list

useradd --create-home --shell /usr/sbin/nologin llmtunnel
install -d -m 700 -o llmtunnel -g llmtunnel /home/llmtunnel/.ssh
nano /home/llmtunnel/.ssh/authorized_keys          # one line for each PC you use, see below; save
chown llmtunnel:llmtunnel /home/llmtunnel/.ssh/authorized_keys
chmod 600 /home/llmtunnel/.ssh/authorized_keys

cat > /etc/ssh/sshd_config.d/60-llmtunnel.conf <<'EOF'
Match User llmtunnel
    AuthenticationMethods publickey
    AllowTcpForwarding remote
    PermitListen 127.0.0.1:8082 127.0.0.1:8084
    X11Forwarding no
    AllowAgentForwarding no
    PermitTTY no
    ForceCommand /usr/sbin/nologin
    ClientAliveInterval 30
    ClientAliveCountMax 3
EOF

sshd -t && echo "config OK"
```

In `authorized_keys`, put this in front of the PC's public key, all on **one line**:

```
restrict,port-forwarding,permitlisten="127.0.0.1:8082" ssh-ed25519 AAAA... labbee-gpu-tunnel
restrict,port-forwarding,permitlisten="127.0.0.1:8084" ssh-ed25519 AAAA... labbee-ai-pc
```

**Only if it says `config OK`**, reload. Keep this SSH window open until you have checked, in a second window, that you can still log in as root.

```bash
systemctl reload ssh
sshd -T -C user=llmtunnel,host=x,addr=1.2.3.4 | grep -iE "allowtcpforwarding|permitlisten"
#   allowtcpforwarding remote
#   permitlisten 127.0.0.1:8082 127.0.0.1:8084
```

## 13. Open the tunnel from the GPU PC

First close the office-network access from step 8; the tunnel doesn't need it. **On the GPU PC** (Administrator):

```powershell
(Get-Content C:\llm\start-llm.ps1) -replace "^\`$bind  = '0.0.0.0'", "`$bind  = '127.0.0.1'" | Set-Content C:\llm\start-llm.ps1 -Encoding utf8
Select-String '^\$bind' C:\llm\start-llm.ps1        # must show '127.0.0.1'
Remove-NetFirewallRule -DisplayName 'LabBee LLM (dev PC only)'
Stop-ScheduledTask 'LabBee LLM'; Get-Process llama-server -ErrorAction SilentlyContinue | Stop-Process
Start-ScheduledTask 'LabBee LLM'
```

Dev Lab Bee can still reach the model after this; see [Dev after Part 3](#dev-after-part-3).

Now connect once by hand, in a **normal** (not Administrator) window:

```powershell
ssh -N -T -i "$env:USERPROFILE\.ssh\labbee_tunnel" -o IdentitiesOnly=yes -o ExitOnForwardFailure=yes -R 127.0.0.1:8082:127.0.0.1:8081 llmtunnel@62.72.59.80
```

The first time, it asks about the SERVER's fingerprint. Type `yes` **only** if it is `SHA256:n1TxLYZtO/zmGXMo3LZXmAIsP7gMt3fbmvBPkm5CrQg`. After that the window stays silent, which means the tunnel is open.

Check **on the SERVER**:

```bash
curl -s http://127.0.0.1:8082/health; echo        # {"status":"ok"}
curl -s http://127.0.0.1:8082/v1/models | grep -o 'Qwen[^"]*' | head -1     # Qwen3.5-4B-Q4_K_M.gguf
ss -ltn | grep 8082                                # must show 127.0.0.1:8082, never 0.0.0.0:8082
```

If all three are right, press Ctrl+C on the GPU PC and make it permanent.

**Tunnel script** (it connects again by itself after a network drop):

```powershell
@'
# Lab Bee: keeps the SSH tunnel to the server open
while ($true) {
  ssh -N -T -i "$env:USERPROFILE\.ssh\labbee_tunnel" -o IdentitiesOnly=yes -o BatchMode=yes `
    -o StrictHostKeyChecking=yes -o ExitOnForwardFailure=yes `
    -o ServerAliveInterval=30 -o ServerAliveCountMax=3 `
    -R 127.0.0.1:8082:127.0.0.1:8081 llmtunnel@62.72.59.80
  Start-Sleep -Seconds 15
}
'@ | Set-Content C:\llm\start-tunnel.ps1 -Encoding utf8
```

**Start it at login** (Administrator):

```powershell
$a = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument '-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File C:\llm\start-tunnel.ps1'
$t = New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\$env:USERNAME"
$s = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName 'LabBee Tunnel' -Action $a -Trigger $t -Settings $s
Start-ScheduledTask 'LabBee Tunnel'
```

Run the three checks on the SERVER again. After a sudden network drop, reconnecting can take about two minutes, because the SERVER first has to notice that the old connection is gone.

## 14. Switch live Lab Bee to the GPU PC

> If you use both PCs, use the `labbee-ai` command from [step 23](#23-choose-which-ai-live-lab-bee-uses) instead of steps 14 and 15.

The live site needs the version of Lab Bee that has the Ask Lab Bee page. **On the SERVER**:

```bash
cd ~/Lab_Bee_React/Backend
cp .env.production ~/env.production.backup          # a copy, outside the repo
nano .env.production                                # add:  LOCAL_LLM_URL=http://127.0.0.1:8082
pm2 restart labbee --update-env
```

Don't commit `.env.production`. Open Ask Lab Bee on the live site: it should show **Online · Qwen3.5-4B-Q4_K_M**.

## 15. Stop using the GPU PC

Remove the `LOCAL_LLM_URL` line and run `pm2 restart labbee --update-env`. Ask Lab Bee then shows Offline and new emails wait, because the SERVER has no model of its own any more (removed on 28 Dec 2026).

### Dev after Part 3

**On the DEV PC**, open a tunnel to the SERVER and keep the window open:

```powershell
ssh -L 8083:127.0.0.1:8082 root@62.72.59.80
```

Then set `LOCAL_LLM_URL=http://127.0.0.1:8083` in `Backend/.env.development` and restart the backend.

---

# Part 4: the RTX 5090 PC (Ubuntu), first for dev, then for live Lab Bee

The **AI PC** (RTX 5090) runs **Ubuntu** and a much larger model than the laptop. You connect **dev** Lab Bee to it first and test everything there. When dev is right, you connect the live site.

```
Steps 16-19   set up the AI PC
Steps 20-21   DEV:   Dev Lab Bee (DEV PC) -> 127.0.0.1:8083 ==SSH==> AI PC :8081

Steps 22-24   LIVE:                             +-- 127.0.0.1:8084 ==SSH==> AI PC   (RTX 5090, Qwen3.8-27B or Qwen4)
                      Lab Bee (SERVER) ---------+-- 127.0.0.1:8082 ==SSH==> GPU PC  (4 GB laptop, Qwen3.5-4B)
                      `labbee-ai` chooses
```

You don't need Parts 1 to 3 first. The laptop is optional.

All commands **on the AI PC** go in a normal Ubuntu terminal, as your normal user, not as root. `sudo` is written where it is needed. The Windows version of this part is in git history: `git show 35b6697:LOCAL_LLM_LAPTOP_GUIDE.md`.

**Two models to choose from:**

| | **Qwen3.8-27B** (start with this) | **Qwen4-35B-A3B** (try second) |
|---|---|---|
| Released | August 2026 | December 2026 |
| Why | Same model family as the laptop's 4B, already tested with Lab Bee, and well proven in llama.cpp | Newer and much faster |
| Speed | 47 tokens/s measured by others on an RTX 6000 Ada; the 5090 should be similar or better | About 170 tokens/s measured by Unsloth on an RTX 5090 |
| Risk | Low | Support is three weeks old. A crash on long texts (about 20,000 tokens) is still open; the script uses the known workaround (`-fa off`) |
| Download | 22 GB | 36 GB |
| Video memory, calculated | about 24 of 32 GB | about 26 of 32 GB, plus 11 GB read from the SSD |
| Licence | Apache-2.0 | Apache-2.0 |

Both read 32,768 tokens at a time, twice the laptop, so long emails are cut far less often. Lab Bee notices the model and its size by itself; no code or setting changes.

## 16. Prepare the AI PC

**On the AI PC:**

```bash
lsb_release -d
nvidia-smi
df -h ~
free -g
```

| Check | Needed |
|---|---|
| Ubuntu version | **24.04 or newer**. The llama.cpp build does not start on 22.04 |
| Memory shown by `nvidia-smi` | About `32000MiB`. If it shows about `24000MiB`, it is the laptop version of the 5090: use the smaller file in step 18 |
| "CUDA Version" at the top right of `nvidia-smi` | **13.0 or higher** |
| Free disk (`Avail`) | 40 GB for Qwen3.8 only, 80 GB for both models |
| RAM (`total`) | 32 GB or more |

**If `nvidia-smi` is missing or the CUDA version is too low**, install the recommended driver and restart:

```bash
sudo apt update
ubuntu-drivers devices          # the 5090 needs a driver whose name ends in "-open"
sudo ubuntu-drivers install
sudo reboot
```

If it asks for a Secure Boot password, choose one. After the restart a blue screen appears: choose **Enroll MOK**, then **Continue**, and enter that password. If you skip it, the driver does not load.

You don't need to install the CUDA toolkit.

**Keep it awake.** This turns off sleep for the whole PC:

```bash
sudo systemctl mask sleep.target suspend.target hibernate.target hybrid-sleep.target
```

Because Windows is on this PC too: after a restart it must start **Ubuntu** by itself, otherwise the AI stays off. Restart once without touching the keyboard to check. Customer text passes through this PC, so use a strong password.

## 17. Download llama.cpp for the 5090

Stable release v1.2.0 (build b13368, 16 Dec 2026), Ubuntu with CUDA 13.5. Two files, about 670 MB.

```bash
mkdir -p ~/llm/bin ~/llm/models ~/llm/download
cd ~/llm/download
curl -fL -O https://github.com/ggml-org/llama.cpp/releases/download/b13368/llama-b13368-bin-ubuntu-cuda-13.5-x64.tar.gz
curl -fL -O https://github.com/ggml-org/llama.cpp/releases/download/b13368/cudart-llama-b13368-bin-ubuntu-cuda-13.5-x64.tar.gz

sha256sum -c <<'EOF'
5e02a5c20816617e12a1a80bccb28adb796effd60a277280bedece458d7f3ebd  llama-b13368-bin-ubuntu-cuda-13.5-x64.tar.gz
23b3f4a151e762dc15690450a4504b6d0e32cce441a6b6fbe9ae9c5cb3cb875d  cudart-llama-b13368-bin-ubuntu-cuda-13.5-x64.tar.gz
EOF
```

Both must say `OK`. **If one says FAILED, stop** and download it again. Then unpack both into the same folder:

```bash
for f in *.tar.gz; do tar xzf "$f" -C ~/llm/bin --strip-components=1; done
~/llm/bin/llama-server --version           # build 13368
~/llm/bin/llama-server --list-devices      # must show CUDA0 with the RTX 5090
```

If `--list-devices` shows no CUDA0, fix that first (see [Troubleshooting](#troubleshooting)).

## 18. Download the models

**Qwen3.8-27B** (22 GB):

```bash
cd ~/llm/models
curl -fL -C - -O https://huggingface.co/unsloth/Qwen3.8-27B-GGUF/resolve/main/Qwen3.8-27B-UD-Q6_K.gguf
echo "6cac55f876015d6d4b94b1656d23f79f424ac9b583652aedf0633dba116576a8  Qwen3.8-27B-UD-Q6_K.gguf" | sha256sum -c
```

**Qwen4-35B-A3B** (36 GB, two files; can wait until later):

```bash
cd ~/llm/models
u=https://huggingface.co/unsloth/Qwen4-35B-A3B-GGUF/resolve/main/UD-Q4_K_XL
curl -fL -C - -O $u/Qwen4-35B-A3B-UD-Q4_K_XL-00001-of-00002.gguf
curl -fL -C - -O $u/Qwen4-35B-A3B-UD-Q4_K_XL-00002-of-00002.gguf
sha256sum -c <<'EOF'
df7f699db92f4950ec820c89925eb40d912ea6a4c3f0388610b37ffe8a9421e6  Qwen4-35B-A3B-UD-Q4_K_XL-00001-of-00002.gguf
419b93856e79a6f2338160d98d3b6b75042c57786af92c3010405b7b808dc4b4  Qwen4-35B-A3B-UD-Q4_K_XL-00002-of-00002.gguf
EOF
```

If a download breaks off, run the same `curl` line again: it continues where it stopped.

**Only for a 24 GB laptop 5090:** download `Qwen3.8-27B-UD-Q4_K_XL.gguf` instead (same address, hash `2a5f3565f39cf885103da591182c1266da64745737b42b452fd3e675369f1211`), put that name in the script in step 19, and leave Qwen4 out.

## 19. Create the scripts and start the model

**a. The two scripts.** Paste the whole block. It creates a start script and a switch script, and picks Qwen3.8:

```bash
cat > ~/llm/start-llm.sh <<'EOF'
#!/usr/bin/env bash
# Lab Bee AI PC: runs the model named in model.txt (qwen3.8 or qwen4)
dir="$(cd "$(dirname "$0")" && pwd)"
until nvidia-smi >/dev/null 2>&1; do echo "waiting for the graphics driver"; sleep 5; done

case "$(tr -d '[:space:]' < "$dir/model.txt")" in
  qwen4)
    model=(-m "$dir/models/Qwen4-35B-A3B-UD-Q4_K_XL-00001-of-00002.gguf" --alias Qwen4-35B-A3B -fa off
           -fit off -ngl 99 --load-mode mmap --lazy-mode on -ot per_layer_token_embd=CPU) ;;
  *)
    model=(-m "$dir/models/Qwen3.8-27B-UD-Q6_K.gguf" --alias Qwen3.8-27B -fa on) ;;
esac

exec "$dir/bin/llama-server" "${model[@]}" \
  --host 127.0.0.1 --port 8081 \
  -c 32768 --parallel 1 \
  --jinja --reasoning off \
  --cache-ram 4096 --sleep-idle-seconds 300 \
  --no-ui --no-slots --offline --cors-origins localhost
EOF

cat > ~/llm/use-model.sh <<'EOF'
#!/usr/bin/env bash
# Switch the model:  use-model.sh qwen3.8   or   use-model.sh qwen4
case "${1:-}" in
  qwen3.8) want=Qwen3.8-27B ;;
  qwen4) want=Qwen4-35B-A3B ;;
  *) echo "Use: use-model.sh qwen3.8 | qwen4"; exit 1 ;;
esac
echo "$1" > "$(dirname "$0")/model.txt"
pkill -x llama-server          # the service starts it again with the new model
echo "Loading $want ..."
for _ in $(seq 60); do
  sleep 3
  if curl -fs -m 3 http://127.0.0.1:8081/health >/dev/null &&
     curl -fs -m 3 http://127.0.0.1:8081/v1/models | grep -q "$want"; then echo "Ready: $want"; exit 0; fi
done
echo "Not ready after 3 minutes. Look at: journalctl -u labbee-llm -n 40"
exit 1
EOF

chmod +x ~/llm/start-llm.sh ~/llm/use-model.sh
echo qwen3.8 > ~/llm/model.txt
```

**b. The service.** It starts the model when the PC starts, even before anyone logs in, and starts it again if it stops:

```bash
sudo tee /etc/systemd/system/labbee-llm.service >/dev/null <<EOF
[Unit]
Description=Lab Bee local AI model
StartLimitIntervalSec=0

[Service]
User=$USER
ExecStart=$HOME/llm/start-llm.sh
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
EOF

sudo systemctl daemon-reload
sudo systemctl enable --now labbee-llm
```

**c. Test it.** Loading can take a minute or more. If the first line is still waiting after 5 minutes, press Ctrl+C and look at the log (`journalctl -u labbee-llm -n 40`):

```bash
until curl -fs http://127.0.0.1:8081/health; do sleep 3; done; echo      # waits, then {"status":"ok"}
curl -s http://127.0.0.1:8081/props | grep -o '"n_ctx":[0-9]*' | head -1     # 32768
curl -s http://127.0.0.1:8081/v1/chat/completions -H 'Content-Type: application/json' \
  -d '{"messages":[{"role":"user","content":"What is a damp heat test for electronic equipment? Answer in 5 sentences."}],"max_tokens":300}' | python3 -c '
import json,sys; r=json.load(sys.stdin)
print(r["choices"][0]["message"]["content"]); print(round(r["timings"]["predicted_per_second"]), "tokens per second")'
nvidia-smi                                                    # llama-server must be listed
```

Write your numbers here:

| Measure | Qwen3.8-27B | Qwen4-35B-A3B |
|---|---|---|
| Writing, tokens per second | | |
| Video memory used | | |

If Qwen3.8 writes slower than about 25 tokens/s, part of it is probably outside the video memory: close games and other programs that use the GPU, then restart the service.

**Commands you will use later (on the AI PC):**

| What | Command |
|---|---|
| Switch the model | `~/llm/use-model.sh qwen4` or `~/llm/use-model.sh qwen3.8` |
| Status | `systemctl status labbee-llm` |
| Stop / start / restart | `sudo systemctl stop labbee-llm` (or `start`, `restart`) |
| Log | `journalctl -u labbee-llm -n 40` |
| GPU use and temperature | `nvidia-smi` |

Lab Bee uses a new model from the next email. An email being read at that moment fails and is tried again.

**Using the same PC for other work (Ollama, R&D).** `--sleep-idle-seconds 300` unloads the model after 5 minutes without work, which frees almost all of the video memory. The next email or question loads it again by itself, so that one takes longer to start. Lab Bee keeps showing Online while it sleeps. Ollama also unloads its models after 5 minutes by default, so both can stay installed and running.

They can't both hold a large model at the same moment. If an email arrives while Ollama is using most of the card, the reading is slow or fails and is tried again. For heavy R&D, stop Lab Bee's model first; emails wait and none are lost:

```bash
sudo systemctl stop labbee-llm        # before heavy R&D
ollama stop <model>                   # afterwards: free the card
sudo systemctl start labbee-llm
```

## 20. Connect dev Lab Bee

The DEV PC reaches the model through SSH over the office network. The model itself stays closed to the network, and the text is encrypted.

**a. On the AI PC**, install the SSH server and note the user name and address:

```bash
sudo apt install -y openssh-server
sudo systemctl enable --now ssh
whoami
hostname -I          # the one starting with 192.168.
```

If `sudo ufw status` says `active`, let the DEV PC in: `sudo ufw allow from 192.168.0.120 to any port 22 proto tcp` (use the DEV PC's current address).

**b. On the DEV PC**, in PowerShell, open the connection with that user name and address, and **keep the window open** while you work:

```powershell
ssh -N -L 8083:127.0.0.1:8081 -o ServerAliveInterval=30 <user>@<AI-PC-address>
```

The first time it asks about the fingerprint; type `yes` if it matches the one shown on the AI PC by `ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub`. Enter the Ubuntu password. The window then stays silent: that means it is connected. In a second window:

```powershell
curl.exe -s http://127.0.0.1:8083/health             # {"status":"ok"}
```

**c.** In `Backend/.env.development`, change the line to:

```
LOCAL_LLM_URL=http://127.0.0.1:8083
```

Restart the backend (Ctrl+C, then `npm run dev`). **Ask Lab Bee** must show **Online · Qwen3.8-27B**.

To go back to the laptop, put its old address back in that line and restart.

## 21. Test on dev

**Before you start.** Dev reads the real sales@ mailbox, and can really send if `MAILBOX_SEND_ALLOWED=true` is in `Backend/.env.development`. You need that line for the thank-you test, so set the safety first:

1. Open **Enquiry Automation > Thank-you email**. Put your own test addresses in the **test list** and Save.
2. Only then choose **Ask before sending** and Save. **Never choose Send automatically on dev.** With an empty test list, real customers would get mails from your dev PC.
3. **Email reading** is on. Real customer emails are read into the dev database too; nothing is sent to them.

**Quick check of the AI:** open **Ask Lab Bee** and ask two or three questions you know the answers to.

**The full test.** Open `/rfq_inbox` and `/enquiry_automation` by address, as the Enquiries menu is still hidden. Send these to sales@ (in To), **from an outside address such as Gmail**: mail from beanalytic.com is staff mail and never gets a thank-you. A sender gets one thank-you in 24 hours, so use a **different address** for each of tests 1 to 3:

| # | Send | Expect in Lab Bee |
|---|---|---|
| 1 | A vibration and thermal enquiry with standard, levels, duration and sample size | New enquiry, tests filled in correctly. Thank-you **Waiting**, with brochures if this address never wrote before |
| 2 | "Please quote for EMI/EMC testing", nothing else | New enquiry, with the missing details listed. Thank-you Waiting |
| 3 | An enquiry that mentions "for a BEL project" | Confidential: the AI does not read it until you click **Send to AI**. Thank-you Waiting |
| 4 | An enquiry with the test list in a PDF or Excel file | Tests taken from the file. No second thank-you if the address was used before |
| 5 | A reply in the thread of test 1 with an extra test | Added to the same enquiry, no new thank-you |
| 6 | A newsletter or a sales offer | No enquiry |
| 7 | From your beanalytic.com address, to sales@ only: forward a customer's request, or write "XYZ Ltd need vibration testing, please quote" | New enquiry for that customer, no thank-you |

Then, for test 1: click **Send** in the Thank-you list and check the mail (same thread, from sales@, brochures open). Take the enquiry through all the steps: feasibility, reply, quotation. Look at **Leads & Follow-ups** too: the enquiries must be listed there.

**Compare the two models:** repeat tests 1 and 4 after `~/llm/use-model.sh qwen4`, and note for each: were all tests found, were the values right, was anything invented, and the seconds taken. Keep the one that makes fewer mistakes; speed matters less, because no one waits for it.

**Dev is done when** all seven tests are right and you have chosen the model.

**Before going live, on dev:**
1. Set the thank-you mode to **Off**, and switch **Email reading** off.
2. Remove `MAILBOX_SEND_ALLOWED` from `Backend/.env.development` and restart. Only the live server may send.

## 22. Deploy, and connect the AI PC to the SERVER

**a. Deploy** the current `main` (at lunch or after hours): on the SERVER, in `~/Lab_Bee_React`, run `./deploy.sh`.

**b. On the AI PC**, make a key for the tunnel:

```bash
mkdir -p ~/.ssh && chmod 700 ~/.ssh
ssh-keygen -t ed25519 -N "" -f ~/.ssh/labbee_tunnel -C "labbee-ai-pc"
cat ~/.ssh/labbee_tunnel.pub
```

Copy the line it prints. Never copy or send the file without `.pub`.

**c. On the SERVER**, do [step 12](#12-create-a-tunnel-only-user-on-the-server) with this key, on the line for port **8084**. If you did step 12 before, only add the key line and check that the `PermitListen` line has both ports.

**d. On the AI PC**, connect once by hand:

```bash
ssh -N -T -i ~/.ssh/labbee_tunnel -o IdentitiesOnly=yes -o ExitOnForwardFailure=yes -R 127.0.0.1:8084:127.0.0.1:8081 llmtunnel@62.72.59.80
```

The first time, type `yes` **only** if the fingerprint is `SHA256:n1TxLYZtO/zmGXMo3LZXmAIsP7gMt3fbmvBPkm5CrQg`. A silent window means the tunnel is open. Check **on the SERVER**:

```bash
curl -s http://127.0.0.1:8084/health; echo        # {"status":"ok"}
ss -ltn | grep 8084                               # 127.0.0.1:8084, never 0.0.0.0:8084
```

**e. Make it permanent.** Press Ctrl+C on the AI PC, then:

```bash
sudo tee /etc/systemd/system/labbee-tunnel.service >/dev/null <<EOF
[Unit]
Description=Lab Bee SSH tunnel to the server (port 8084)
StartLimitIntervalSec=0

[Service]
User=$USER
ExecStart=/usr/bin/ssh -N -T -i $HOME/.ssh/labbee_tunnel -o IdentitiesOnly=yes -o BatchMode=yes -o StrictHostKeyChecking=yes -o ExitOnForwardFailure=yes -o ServerAliveInterval=30 -o ServerAliveCountMax=3 -R 127.0.0.1:8084:127.0.0.1:8081 llmtunnel@62.72.59.80
Restart=always
RestartSec=15

[Install]
WantedBy=multi-user.target
EOF

sudo systemctl daemon-reload
sudo systemctl enable --now labbee-tunnel
```

Run the two checks on the SERVER again. Then restart the AI PC and, without logging in, wait two minutes and check once more: both services must start by themselves.

## 23. Choose which AI live Lab Bee uses

**On the SERVER**, create the command `labbee-ai` once:

```bash
cat > /usr/local/bin/labbee-ai <<'EOS'
#!/usr/bin/env bash
# Which AI does Lab Bee use?   labbee-ai status | pc | laptop
set -euo pipefail
ENV_FILE="${ENV_FILE:-/root/Lab_Bee_React/Backend/.env.production}"
port() { case "$1" in pc) echo 8084 ;; laptop) echo 8082 ;; esac; }
health() { curl -fs -m 5 "http://127.0.0.1:$1/health" >/dev/null 2>&1; }
model() { curl -fs -m 5 "http://127.0.0.1:$1/v1/models" | grep -o '"id":"[^"]*"' | head -1 | cut -d'"' -f4; }

case "${1:-status}" in
  status)
    for n in pc laptop; do
      p=$(port $n); if health "$p"; then echo "$n (port $p): online, $(model "$p")"; else echo "$n (port $p): offline"; fi
    done
    echo "Lab Bee uses: $(grep -E '^LOCAL_LLM_URL=' "$ENV_FILE" || echo 'none chosen yet')"
    ;;
  pc | laptop)
    p=$(port "$1")
    health "$p" || { echo "$1 is offline (port $p). Nothing changed."; exit 1; }
    cp -p "$ENV_FILE" /root/env.production.backup
    if grep -qE '^LOCAL_LLM_URL=' "$ENV_FILE"; then
      sed -i -E "s|^LOCAL_LLM_URL=.*|LOCAL_LLM_URL=http://127.0.0.1:$p|" "$ENV_FILE"
    else
      printf '\nLOCAL_LLM_URL=http://127.0.0.1:%s\n' "$p" >> "$ENV_FILE"
    fi
    pm2 restart labbee --update-env >/dev/null
    echo "Lab Bee now uses: $1, $(model "$p")"
    ;;
  *) echo "Use: labbee-ai status | pc | laptop"; exit 1 ;;
esac
EOS
chmod +x /usr/local/bin/labbee-ai
```

Then:

| Command (on the SERVER) | What it does |
|---|---|
| `labbee-ai status` | Shows which AIs are online, and which one Lab Bee uses |
| `labbee-ai pc` | Use the RTX 5090 PC |
| `labbee-ai laptop` | Use the 4 GB laptop |

It refuses to switch to an AI that is offline. Switching restarts Lab Bee, which takes a few seconds. Lab Bee does **not** switch by itself: if the chosen PC goes off, emails wait and are read when it is back.

## 24. Test on the live site, and start the pilot

**Before you start**

1. Dev is switched off as at the end of [step 21](#21-test-on-dev): thank-you Off, email reading off, no `MAILBOX_SEND_ALLOWED`. Otherwise both create enquiries from the same mails.
2. On the SERVER, `Backend/.env.production` contains `AI_PROVIDER=local` and `MAILBOX_SEND_ALLOWED=true`. Then run `labbee-ai pc`, which also restarts Lab Bee.
3. On **live**, open Enquiry Automation as Administration. Live has its own database, so enter everything again:
   - **Thank-you email:** write the text, add the brochures, put your test addresses in the **test list**, choose **Ask before sending**, Save. Click **Send a test**.
   - **Email reading:** switch it on.

**Know this:** the test list limits only the thank-you. With reading on, **real customer emails are read too**, become enquiries on live, and notify the teams. Tell the teams first.

Repeat tests 1, 3 and 5 of [step 21](#21-test-on-dev) on live, and click **Send** for test 1. If dev was right, this is enough. An address that got a thank-you from dev is no longer a new customer, so expect no brochures for it.

**When you finish:** mark the test enquiries as closed, and empty the test list to begin the pilot (`QUOTATION_AUTOMATION_PLAN.md` 4.11).

## Live: daily use and changes

How it runs since 30 December 2026:

```
Browser -> Lab Bee (SERVER, pm2 "labbee") -> 127.0.0.1:8084 ==SSH tunnel==> AI PC :8081 (labbee-llm)
                                                             (opened by the AI PC, service labbee-tunnel)
```

The AI PC connects out to the SERVER, so live does not depend on the AI PC's office address. Only dev does (step 20).

**Is it working?**

| Where | Command | Should show |
|---|---|---|
| SERVER | `labbee-ai status` | `pc (port 8084): online` and `LOCAL_LLM_URL=http://127.0.0.1:8084` |
| AI PC | `systemctl is-active labbee-llm labbee-tunnel` | `active` twice |
| AI PC | `systemctl is-enabled labbee-llm labbee-tunnel` | `enabled` twice, so both start with the PC |
| Lab Bee | Enquiry Automation > Email reading | "Last check" is `success` |

**What happens when the AI PC is off** (tested 30 December with a stand-in AI: off, loading, dropped, cut off in the middle of an answer):

| Feature | Behaviour |
|---|---|
| Lab Bee itself | Keeps running; all other pages work |
| Ask Lab Bee | Shows Offline; old chats still open |
| Emails | Wait without using up their attempts; read when the AI is back, 10 waiting mails per check |
| Tests of an enquiry | Tried again every 15 minutes until the AI is back; staff can enter them by hand |
| Draft quotation | Still made, with a note that the AI could not read the values |
| Breakdown documents | Kept; the form is filled in by hand |

**Changes**

| You want to | Do this |
|---|---|
| Update Lab Bee | Deploy as usual; the tunnel is not affected |
| Change the model | On the AI PC: `~/llm/use-model.sh` (step 19); the tunnel stays |
| Pause the connection | On the AI PC: `sudo systemctl stop labbee-tunnel` (`start` to go on) |
| Move Lab Bee to another server | Step 12 on the new server; connect once by hand from the AI PC (step 22d) and check the new server's fingerprint; change the address in `/etc/systemd/system/labbee-tunnel.service`; `sudo systemctl daemon-reload && sudo systemctl restart labbee-tunnel`; then step 23 on the new server |
| Stop reading emails | Lab Bee: Enquiry Automation > Email reading, switch off, Save |

**Good to know from the first day**
- As long as nobody has saved the Enquiry Automation page, live follows `EMAIL_INTAKE_ENABLED` in `.env.production`. It was `true`, so live started reading as soon as the AI was connected.
- 102 mails since 23 December were waiting at that moment. They get no thank-you, because only mails received after it was switched on do.
- In step 12, a key set in a shell variable needs quotes (`KEY='ssh-ed25519 AAAA... name'`). Without them the key is saved empty and the AI PC gets `Permission denied (publickey)`.

---

# Reference

## Lab Bee uses only the local AI (decided 14 Dec 2026)

No customer text goes to Claude any more. The setting is `AI_PROVIDER` in the backend .env file:

| Value | Meaning |
|---|---|
| `local`, or not set | Everything uses the model at `LOCAL_LLM_URL`. Claude is blocked in the code. |
| `claude` | Claude is used again |

| Feature | How the local AI does it |
|---|---|
| Email reading | Two steps: sort the email, then read the details. A standard or method that is not written in the email is removed. |
| Send to AI (confidential enquiries) | The same local reading, only after a person clicks it |
| Test type and values (Tests & hours) | One test at a time. Durations, temperatures and cycles the customer did not write are removed and named in the note. |
| Customer details, NABL scope suggestions | Same screens as before, checked by staff |
| Breakdown documents (service reports, invoices) | Suggests values for the form. Values not written in the document are left out, and nothing is saved before Save |
| Ask Lab Bee | Chat only; it can't see Lab Bee's records. Chats are kept 12 months and Administration can read them |

**When the AI is off:** see the table in [Live: daily use and changes](#live-daily-use-and-changes).

**Not read:** scanned PDFs, images, and old .doc/.xls files. The email's attachment notes say so.

**Live site:** connected to the AI PC since 30 December 2026. The server's `.env.production` has `LOCAL_LLM_URL=http://127.0.0.1:8084` and `MAILBOX_SEND_ALLOWED=true`; without `AI_PROVIDER` the default is `local`.

**After the split into two steps (14 Dec 2026, compared with Claude's earlier answers):**

| Check | Result |
|---|---|
| Sorting 61 stored emails | 55 the same as Claude, no enquiry missed, 2 extra emails sent to staff |
| Full reading of 27 emails | 23 sorted the same, 119 tests listed where Claude listed 125, no made-up standards |
| Time per email | Usually 9 to 31 seconds, up to about 140 seconds for an enquiry with 39 tests |
| Still weak | Can merge two tests into one, miss a standard, or put it on the wrong test. Staff must check. |

## Troubleshooting

| Symptom | Cause and fix |
|---|---|
| `--list-devices` shows no CUDA device | The second zip (`cudart-...`) wasn't unpacked into `C:\llm\bin`, or the driver is too old. Check that `nvidia-smi` shows CUDA 12.4 or higher. |
| A `VCRUNTIME140.dll` or `MSVCP140.dll` error | Install the latest "Microsoft Visual C++ Redistributable (x64)" from Microsoft. |
| `out of memory` when starting | Close games, browsers with video, and other programs using the GPU (`nvidia-smi` lists them). Then try `'-c', '12288'` in the script. If that fails, use the smaller model below. |
| Very slow answers | Charger disconnected, laptop too hot, or part of the model is in RAM. Check `nvidia-smi` during an answer: GPU use should be high. |
| Works on the GPU PC, but not from the DEV PC | Check in this order: `$bind` is `0.0.0.0`; both PCs are on the same network; the DEV PC's address still matches the firewall rule; no VPN is on. |
| Windows asks to allow `llama-server` through the firewall | **Allow** opens it to every PC on the network. **Cancel** creates a blocking rule that beats your step 8 rule. Either way, delete the rules Windows made with the command below, then do step 8 again. |
| Ask Lab Bee shows **Offline** | In order: health on the GPU PC; then from the DEV PC or SERVER (port 8081 or 8082); then the `LOCAL_LLM_URL` spelling; then whether the backend was restarted. |
| Comparison page says "systemctl start llm-chat on the server" | That message was written for the SERVER's model. Here it means the GPU PC can't be reached. |
| Comparison: "answer was cut off at ... tokens" or "did not return valid JSON" | The answer may use all the room the email leaves in the context, so either the enquiry is very large or the model rambled. Run it once more. If it happens again, mark that email Wrong, with a note. |
| Tunnel: `remote port forwarding failed` | The old connection is still held on the SERVER. Wait two minutes. If it stays, run `ss -ltnp \| grep 8082` on the SERVER. |
| Tunnel: `Permission denied (publickey)` | The key line in `authorized_keys` is incomplete or split over two lines, or the owner and permissions from step 12 are wrong. |
| AI PC: Qwen4 stops with `illegal memory access` | A known llama.cpp bug. Check that its line in `start-llm.sh` has `-fa off`; otherwise switch to `qwen3.8`. |
| AI PC: `out of memory` when loading | Something else uses the card (`nvidia-smi`), or it is the 24 GB version (step 18). For Qwen4, change `-c 32768` to `-c 16384` in `start-llm.sh`. |
| AI PC: `GLIBC_2.38 not found` | Ubuntu is older than 24.04. Upgrade Ubuntu. |
| AI PC: `--list-devices` shows no CUDA0 | `nvidia-smi` must work first (step 16; with Secure Boot, the Enroll MOK screen). Then check that `ls ~/llm/bin/libcudart.so.13` finds the file; if not, unpack both files again (step 17). |
| AI PC: the service fails with `status=203/EXEC` or `217/USER` | It was created as root or by another user. Create it again (step 19b) as your normal user. |
| Dev shows **Offline** with the AI PC | The `ssh -L` window (step 20) was closed or dropped. Open it again. |
| `labbee-ai pc` says offline | On the AI PC: `systemctl status labbee-llm labbee-tunnel`. Then run `labbee-ai status` again. |
| Tunnel: `Host key verification failed` | Connect once by hand (step 13) from the same Windows account. If it says the key has *changed*, stop and check the fingerprint first. |

Delete every firewall rule for llama-server (Administrator):

```powershell
Get-NetFirewallApplicationFilter | Where-Object Program -like '*llama-server.exe' | Get-NetFirewallRule | Remove-NetFirewallRule
```

## Use a smaller model

Qwen3-1.7B is the model the SERVER uses. It needs about half the memory and is faster, but its answers are weaker:

```powershell
cd C:\llm\models
curl.exe -L -O https://huggingface.co/ggml-org/Qwen3-1.7B-GGUF/resolve/main/Qwen3-1.7B-Q4_K_M.gguf
(Get-FileHash Qwen3-1.7B-Q4_K_M.gguf).Hash    # d2387ca2dbfee2ffabce7120d3770dadca0b293052bc2f0e138fdc940d9bc7b5
```

Change `$model` in `C:\llm\start-llm.ps1` to the new file name, then stop and start the task. Lab Bee picks up the new name within a minute.

## Remove everything

**GPU PC** (Administrator):

```powershell
'LabBee Tunnel', 'LabBee LLM' | ForEach-Object {
  Stop-ScheduledTask $_ -ErrorAction SilentlyContinue
  Unregister-ScheduledTask $_ -Confirm:$false -ErrorAction SilentlyContinue
}
Get-Process llama-server -ErrorAction SilentlyContinue | Stop-Process
Get-NetFirewallRule -DisplayName 'LabBee LLM*' -ErrorAction SilentlyContinue | Remove-NetFirewallRule
Remove-Item C:\llm -Recurse -Force
Remove-Item "$env:USERPROFILE\.ssh\labbee_tunnel*"
```

Restart the GPU PC afterwards, so that no tunnel is left open.

**AI PC** (Ubuntu):

```bash
sudo systemctl disable --now labbee-tunnel labbee-llm
sudo rm -f /etc/systemd/system/labbee-tunnel.service /etc/systemd/system/labbee-llm.service
sudo systemctl daemon-reload
rm -rf ~/llm ~/.ssh/labbee_tunnel ~/.ssh/labbee_tunnel.pub
```

**SERVER** (only if you did Part 3 or step 22; first do step 15):

```bash
rm /etc/ssh/sshd_config.d/60-llmtunnel.conf && sshd -t && systemctl reload ssh
pkill -u llmtunnel; userdel -r llmtunnel
```

**DEV PC:** remove the `LOCAL_LLM_URL` line from `Backend/.env.development`.

If the GPU PC is ever lost or stolen, run the SERVER commands straight away. They cancel its key.

## What was tested while writing this (14 Dec 2026)

| Tested | Result |
|---|---|
| The same llama.cpp release (b12977, CPU build) with these options, and the start script | Works, and the script restarts the model after a crash |
| Ask Lab Bee's type of streamed chat call | Works |
| Lab Bee's email reader: context size, token count, JSON answer | Connects and reads 16,384. With a tiny 0.8B model, one of three answers was cut off at the limit; the other two finished. |
| Prompts in the log file | Not written there at the normal log level |
| API key on llama-server | Lab Bee's `/props`, `/v1/models` and `/tokenize` calls are refused, which is why this guide uses the firewall and the tunnel instead |

**First test with the GPU PC (Qwen3.5-4B, from the DEV PC over the office network), before email reading was split into two steps:**

| Tested | Result |
|---|---|
| Chat | First word after 0.6 s |
| Five made-up emails (enquiry, slot request, MTBF service, invoice, long EMI enquiry) | All five classified correctly, 6 to 23 seconds each |
| Weak points | Sometimes drops a duration, and lists things as missing that the email does give. |
| Fixed in `localIntakeAgent.js` | The model now sees the field descriptions (EMI tests were labelled "electrical"), and the answer is no longer limited to 3,000 tokens. |
| One real enquiry with 39 tests | All 39 tests found, the same names as Claude, in 141 seconds. Weak: every test was labelled "environmental", and 14 items were listed where Claude listed 10. |

**Not tested yet:** more real customer emails, and the SSH tunnel (Part 3).

**Part 4 (24 Dec 2026):**

| Tested | Result |
|---|---|
| Steps 17 and 19 on Ubuntu (in WSL): the real CUDA 13.5 download, both scripts and the service, with a small stand-in model on the processor | Hashes right; start, chat, switching both ways, the 32,768 context and restart after a crash all work; the service is set to start with the PC; prompts are not in the log |
| `--sleep-idle-seconds` (same release, processor, small model) | Unloads when idle, although Lab Bee's status checks go on; wakes by itself for a token count and a JSON question |
| The tunnel service of step 22 | Created and valid |
| Step 12 settings and keys, on a real SSH server | Each key opens only its own port; every other port and any command are refused |
| `labbee-ai`, with stand-ins for the AI and pm2 | Works, and changes nothing when the chosen AI is offline |

**On the real machines (24 to 30 Dec 2026):**

| Tested | Result |
|---|---|
| RTX 5090 with Qwen3.8-27B | 86 tokens/s when nothing else uses the card. Much slower (2 tokens/s) while another job holds the video memory |
| Dev (steps 20 and 21) | Emails, replies, confidential mails and the thank-you worked |
| Made-up service report for TCC-1 | Read fully right in 8.5 seconds |
| Live (steps 22 to 24) | Tunnel, `labbee-ai pc`, Ask Lab Bee, a breakdown document and the three test mails worked |
| **Not tested or not confirmed** | Qwen4, scans and photos (can't be read), and that both services come back by themselves after a restart of the AI PC |
