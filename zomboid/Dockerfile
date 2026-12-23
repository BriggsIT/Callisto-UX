# Project Zomboid dedicated server: SteamCMD, plus Python for supervisor.py (standard library only).
# The game itself isn't in the image: supervisor.py installs or updates it into data/server with SteamCMD
# before every start, as Steam's anonymous user.
#
# Base: cm2network/steamcmd, SteamCMD on Debian 13 (trixie) as the user "steam", uid 1000 (myserver).
# It has no version tags, so pinned by digest (steam-trixie as of Dec 2026, built 14 Mar 2026); see
# README.md, "Updating", to move it on.
FROM cm2network/steamcmd:steam-trixie@sha256:45f6515d6c4dcde659c9ad6872bdbeacd1bf5c4e7f241829c4d2f28fb5eda581

USER root
# upgrade first: the pinned base is a snapshot, and install alone never updates what it already has,
# so without it a rebuild wouldn't pick up Debian's security fixes. python3 is Debian 13's 3.13.
RUN apt-get update \
 && apt-get upgrade -y \
 && apt-get install -y --no-install-recommends python3 \
 && rm -rf /var/lib/apt/lists/*
COPY supervisor.py /app/supervisor.py
USER steam
CMD ["python3", "/app/supervisor.py"]
