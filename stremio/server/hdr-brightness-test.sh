# Brightness and speed of candidate HDR->SDR chains, on made-up 4K HDR10 frames (no stream, no address).
# Run on the server: docker exec -i stremio-server sh -s < ~/homeserver/stremio/server/hdr-brightness-test.sh
# Nothing changes: its files live only in the container's /tmp, and it removes them. Explained in ../README.md, "HDR and Quick Sync".
cd /tmp || exit 1
F=${F:-/usr/lib/jellyfin-ffmpeg/ffmpeg}
HW=${HW-"-init_hw_device vaapi=va:,driver=iHD,kernel_driver=i915 -init_hw_device qsv=qs@va -filter_hw_device qs -hwaccel vaapi -hwaccel_output_format vaapi"}
DL=${DL-hwdownload,format=nv12}
# One grey per frame: PQ black, 1, 10, 100, 250, 1000 nits.
LV='if(eq(N,0),64,if(eq(N,1),200,if(eq(N,2),327,if(eq(N,3),509,if(eq(N,4),593,723)))))'
X=log-level=error:colorprim=bt2020:transfer=smpte2084:colormatrix=bt2020nc:range=limited
MD='master-display=G(13250,34500)B(7500,3000)R(34000,16000)WP(15635,16450)L(10000000,1):max-cll=1000,400'
mk() { $F -nostdin -hide_banner -v error -y -f lavfi -i "$1" -c:v libx265 -preset ultrafast -x265-params "$2" "$3" || { echo "making $3 failed"; exit 1; }; }
mk "nullsrc=s=3840x2160:r=24:d=0.25,format=yuv420p10le,geq=lum='$LV':cb=512:cr=512" "$X:$MD" meta.mkv
mk "nullsrc=s=3840x2160:r=24:d=0.25,format=yuv420p10le,geq=lum='$LV':cb=512:cr=512" "$X" bare.mkv
TM=${TM-tonemap_vaapi=format=nv12:t=bt709:m=bt709:p=bt709}
SC=${SC-scale_vaapi=1920:-2:mode=fast}
DLP=${DLP-hwdownload,format=p010}
UP=${UP-hwupload_vaapi,scale_vaapi=format=nv12}
cpu() { echo "$SC:format=p010,$DLP,format=yuv420p10le,setparams=range=tv:color_primaries=bt2020:color_trc=smpte2084:colorspace=bt2020nc,zscale=t=linear:npl=$1,format=gbrpf32le,zscale=p=bt709,tonemap=tonemap=mobius:desat=0:peak=$2,zscale=t=bt709:m=bt709:r=tv,format=nv12,$UP"; }
CHAINS=${CHAINS-"now|$TM,$SC:format=nv12
gpu-b8|procamp_vaapi=b=8,$TM,$SC:format=nv12
gpu-b16|procamp_vaapi=b=16,$TM,$SC:format=nv12
gpu-c1.2|$TM,procamp_vaapi=c=1.2,$SC:format=nv12
cpu-203|$(cpu 203 5)
cpu-150|$(cpu 150 6.7)
cpu-100|$(cpu 100 10)"}
y() { $F -nostdin -hide_banner -v error $HW -i "$1" -vf "$2,$DL,signalstats,metadata=print:key=lavfi.signalstats.YAVG:file=-" -f null - 2>&1 | sed -n 's/.*YAVG=\([0-9]*\).*/\1/p; s/.*\(rror.*\)/\1/p' | tr '\n' ' '; }
echo "Y per grey (black 1 10 100 250 1000 nits). mpv-like targets: 16 41 79 179 221 235 (203-nit white), 16 50 100 204 228 235 (100-nit white)"
echo "$CHAINS" | while IFS='|' read -r n c; do echo "$n with-metadata: $(y meta.mkv "$c")  no-metadata: $(y bare.mkv "$c")"; done
# Speed: 5 s of moving 4K HDR10 through GPU decode, the chain and the server's h264_qsv settings (-threads 9 = 12 cores x 0.75,
# which ffmpeg 4.4 also uses for filter threads). Real time if rtime < 5 s; two at once need < 2.5 s.
mk "testsrc2=s=3840x2160:r=24:d=5,format=yuv420p10le" "$X:$MD" move.mkv
ENC=${ENC-"-threads 9 -c:v h264_qsv -preset:v veryfast -profile:v high -look_ahead 0 -b:v 8000000 -maxrate 8000000 -bufsize 16000000"}
HM=${HM-hwmap=derive_device=qsv,format=qsv}
echo "$CHAINS" | grep -E '^(now|gpu-b16|cpu-203)\|' | while IFS='|' read -r n c; do
  echo "$n speed: $($F -nostdin -hide_banner -nostats -benchmark $HW -i move.mkv -vf "$c,$HM" $ENC -f null - 2>&1 | grep -oE 'rtime=[0-9.]+s|rror.*' | head -2 | tr '\n' ' ')"
done
rm -f meta.mkv bare.mkv move.mkv
