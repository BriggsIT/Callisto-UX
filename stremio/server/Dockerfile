# Stremio's streaming server image (built from github.com/Stremio/server-docker), with one line of its server.js
# changed: when the server re-encodes an HDR10 video, the GPU lifts its brightness (procamp_vaapi b=16, Jellyfin's
# default in front of Intel's tone map, which on its own crushes mid-tones) and tone-maps it to SDR (tonemap_vaapi),
# instead of only relabelling its colours BT.709, which looks grey ("HDR and Quick Sync" in ../README.md). Only with a VA-API
# profile chosen (qsv-linux or vaapi-renderD128, Settings > Streaming): they decode on the GPU, so the chain starts
# with VA-API frames (P010 for 10-bit video), which tonemap_vaapi takes as they are. Without a profile, with
# another one or for SDR video, the line builds exactly what it did. Checked against v4.23.0 (its server.js,
# sha256 0a69dfda…43e8). To update: ../README.md, "Updating".
FROM stremio/server:v4.23.0
# At that line, options.video is the probe's video stream (isHdr: BT.2020 with PQ) and accelConfig.scale the
# profile's scaler. replace_once stops the build unless the old text is there exactly once (server.js changed shape).
# The old text includes ${accelConfig.colorSpace}, so a renamed accelConfig stops the build too.
RUN replace_once='const fs = require("fs"); const [file, from, to] = process.argv.slice(1); const text = fs.readFileSync(file, "utf8"); if (text.split(from).length !== 2) { console.error(file + ": expected exactly once: " + from); process.exit(1); } fs.writeFileSync(file, text.replace(from, () => to));' \
 && node -e "$replace_once" /stremio/server.js \
      'filters.unshift(`setparams=color_primaries=${accelConfig.colorSpace}' \
      'filters.unshift(options.video.isHdr && "scale_vaapi" === accelConfig.scale ? "procamp_vaapi=b=16,tonemap_vaapi=format=nv12:t=bt709:m=bt709:p=bt709" : `setparams=color_primaries=${accelConfig.colorSpace}'
