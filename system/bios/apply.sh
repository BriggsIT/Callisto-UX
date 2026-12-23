#!/usr/bin/env bash
# Check (and try to set) the BIOS settings this server needs, on HP business desktops only, via the hp-bioscfg driver.
# Run: sudo ./apply.sh   (changes take effect at the next boot)
# Reading always works. Some models' firmware rejects writes (a ProDesk 400 G7 does: kernel log hp_bioscfg error 0x4
# "Invalid command type"), so anything reported FAILED must be set by hand in F10 setup. Exit code 1 if any did.
set -euo pipefail

ATTR=/sys/class/firmware-attributes/hp-bioscfg/attributes

declare -A WANT=(
  ["Wake On LAN"]="Boot to Hard Drive"     # wake from S5 and boot the SSD (not PXE)
  ["S5 Maximum Power Savings"]="Disable"   # Enable cuts power to the NIC, breaking WoL
  ["After Power Loss"]="Power On"          # boot when power returns (after a power cut, or a smart plug switched off and on)
)

[[ -d $ATTR ]] || { echo "hp-bioscfg not loaded ($ATTR missing)"; exit 1; }

failed=0

for name in "${!WANT[@]}"; do
  want=${WANT[$name]}
  cur=$(cat "$ATTR/$name/current_value")
  if [[ $cur == "$want" ]]; then
    echo "ok       $name = $cur"
  elif printf '%s' "$want" 2>/dev/null > "$ATTR/$name/current_value"; then
    echo "changed  $name: $cur -> $(cat "$ATTR/$name/current_value")"
  else
    echo "FAILED   $name = $cur (want: $want); write refused (needs root; some firmware refuses anyway), set it in F10 setup"
    failed=1
  fi
done

[[ -e $ATTR/pending_reboot ]] && echo "pending_reboot: $(cat "$ATTR/pending_reboot")"
exit $failed
