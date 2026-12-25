# Tools

Part of [Callisto](../README.md).

- `WakeServer.ps1`: wakes myserver from a Windows PC at home with a magic packet, then waits up to two minutes for it to answer ping. Needs [WakeMeOnLan](https://www.nirsoft.net/utils/wake_on_lan.html) installed at `C:\Program Files (x86)\WMoL\`. It needs wake-on-LAN on in the firmware and the network card ([system/README.md](../system/README.md), netplan and BIOS), and the PC on the same home network. It can't help if the server has lost power (switched off at the wall, say): for that, set the firmware to power on after a power loss.
