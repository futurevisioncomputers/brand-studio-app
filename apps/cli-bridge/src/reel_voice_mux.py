"""
Mixes a natural Hindi (hi-IN) Edge TTS voiceover + sidechain-ducked chord music bed
onto an exported Canva MP4 Reel when the MP4 has no real audio track.
"""

from __future__ import annotations

import asyncio
import json
import re
import subprocess
import sys
import tempfile
from pathlib import Path

import edge_tts
import imageio_ffmpeg

FF = imageio_ffmpeg.get_ffmpeg_exe()
DEFAULT_VOICES = ("hi-IN-SwaraNeural", "hi-IN-MadhurNeural", "en-IN-NeerjaNeural")


def probe_media(path: Path) -> tuple[float, bool, float | None]:
    """Returns (duration_s, has_audio_stream, max_volume_db)."""
    res = subprocess.run(
        [FF, "-hide_banner", "-i", str(path)],
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
    )
    m = re.search(r"Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)", res.stderr)
    dur = int(m.group(1)) * 3600 + int(m.group(2)) * 60 + float(m.group(3)) if m else 20.0
    has_audio = bool(re.search(r"Stream\s+#\d+:\d+.*:\s*Audio:", res.stderr))
    if not has_audio:
        return dur, False, None
    vol = subprocess.run(
        [FF, "-hide_banner", "-i", str(path), "-af", "volumedetect", "-f", "null", "-"],
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
    )
    vm = re.search(r"max_volume:\s*(-?\d+(?:\.\d+)?)\s*dB", vol.stderr)
    return dur, True, (float(vm.group(1)) if vm else -99.0)


async def _synth_edge_tts(text: str, out_mp3: Path, voice: str) -> str:
    attempts = [v for v in (voice, *DEFAULT_VOICES) if v]
    seen: list[str] = []
    for candidate in attempts:
        if candidate in seen:
            continue
        seen.append(candidate)
        try:
            comm = edge_tts.Communicate(text, voice=candidate, rate="+2%")
            buf = bytearray()
            async for chunk in comm.stream():
                if chunk.get("type") == "audio":
                    buf.extend(chunk["data"])
            if buf:
                out_mp3.write_bytes(bytes(buf))
                return candidate
        except Exception:
            await asyncio.sleep(0.5)
            continue
    raise RuntimeError("Could not synthesize Hindi Edge TTS voiceover.")


def _build_music_wav(total_seconds: float, out_wav: Path) -> None:
    beat = 60.0 / 124.0
    sub_kick = f"0.30*sin(2*PI*(52+65*exp(-18*mod(t,{beat:.4f})))*mod(t,{beat:.4f}))*exp(-9*mod(t,{beat:.4f}))"
    chord_a = "if(lt(mod(t,8),2),220,if(lt(mod(t,8),4),174.61,if(lt(mod(t,8),6),261.63,196.00)))"
    chord_b = "if(lt(mod(t,8),2),261.63,if(lt(mod(t,8),4),220.00,if(lt(mod(t,8),6),329.63,246.94)))"
    chord_c = "if(lt(mod(t,8),2),329.63,if(lt(mod(t,8),4),261.63,if(lt(mod(t,8),6),392.00,293.66)))"
    pluck = f"(0.28+0.72*exp(-5*mod(t,{beat/2:.4f})))"
    arp = f"({pluck})*(0.10*sin(2*PI*{chord_a}*t)+0.08*sin(2*PI*{chord_b}*t)+0.06*sin(2*PI*{chord_c}*t))"
    expr = f"{sub_kick}+{arp}"
    af = (
        f"lowpass=f=2600,afade=t=in:st=0:d=0.3,afade=t=out:st={max(0.2, total_seconds - 0.8):.3f}:d=0.8,"
        "loudnorm=I=-16:TP=-1.5:LRA=7,aformat=channel_layouts=stereo"
    )
    subprocess.run(
        [
            FF, "-y", "-loglevel", "error", "-f", "lavfi",
            "-i", f"aevalsrc='{expr}':s=48000:d={total_seconds:.3f}",
            "-af", af, "-ar", "48000", "-ac", "2", str(out_wav),
        ],
        check=True,
        capture_output=True,
    )


def mux_reel_voiceover(
    video_path: Path,
    script: str,
    voice: str = "hi-IN-SwaraNeural",
    force: bool = False,
) -> dict:
    clean_script = re.sub(r"\s+", " ", str(script or "")).strip()
    if not clean_script:
        raise ValueError("Spoken voiceover script is empty.")
    if not video_path.exists():
        raise FileNotFoundError(f"Reel MP4 not found: {video_path}")

    vid_dur, has_audio, max_db = probe_media(video_path)
    if not force and has_audio and max_db is not None and max_db > -50.0:
        return {"ok": True, "skipped": True, "reason": "Audio already present", "duration": vid_dur, "maxVolumeDb": max_db}

    with tempfile.TemporaryDirectory(prefix="reel-vox-") as tmp:
        td = Path(tmp)
        vox_mp3 = td / "voice.mp3"
        music_wav = td / "bed.wav"
        mixed_wav = td / "mixed.wav"
        out_mp4 = td / "muxed.mp4"

        used_voice = asyncio.run(_synth_edge_tts(clean_script, vox_mp3, voice))
        vox_dur, _, _ = probe_media(vox_mp3)

        # Speed up slightly (up to 1.18x) if speech runs slightly longer than video, or extend video hold smoothly.
        tempo = 1.0
        target_dur = vid_dur
        pad_extra = 0.0
        if vox_dur + 0.6 > vid_dur:
            ratio = (vox_dur + 0.6) / max(vid_dur, 4.0)
            if ratio <= 1.18:
                tempo = min(1.18, max(1.0, ratio))
            else:
                tempo = 1.15
                adj_vox = vox_dur / tempo
                pad_extra = max(0.0, (adj_vox + 0.8) - vid_dur)
                target_dur = vid_dur + pad_extra

        _build_music_wav(target_dur, music_wav)

        tempo_filter = f"atempo={tempo:.3f}," if tempo > 1.005 else ""
        fc = ";".join([
            f"[1:a]{tempo_filter}aresample=48000,aformat=channel_layouts=stereo,adelay=250|250,apad=whole_dur={target_dur:.3f},volume=1.6[vox_raw]",
            "[vox_raw]asplit=2[vox][key]",
            "[0:a]volume=0.22[bed]",
            "[bed][key]sidechaincompress=threshold=0.02:ratio=7:attack=25:release=380[duck]",
            "[vox][duck]amix=inputs=2:duration=first:normalize=0,loudnorm=I=-14:TP=-1.5:LRA=7[out]",
        ])
        subprocess.run(
            [
                FF, "-y", "-loglevel", "error",
                "-i", str(music_wav), "-i", str(vox_mp3),
                "-filter_complex", fc, "-map", "[out]",
                "-ar", "48000", "-ac", "2", str(mixed_wav),
            ],
            check=True,
            capture_output=True,
        )

        if pad_extra > 0.05:
            subprocess.run(
                [
                    FF, "-y", "-loglevel", "error",
                    "-i", str(video_path), "-i", str(mixed_wav),
                    "-vf", f"tpad=stop_mode=clone:stop_duration={pad_extra:.3f}",
                    "-map", "0:v:0", "-map", "1:a:0",
                    "-c:v", "libx264", "-preset", "veryfast", "-crf", "21", "-pix_fmt", "yuv420p",
                    "-c:a", "aac", "-b:a", "192k", "-ar", "48000",
                    "-movflags", "+faststart", "-shortest", str(out_mp4),
                ],
                check=True,
                capture_output=True,
            )
        else:
            subprocess.run(
                [
                    FF, "-y", "-loglevel", "error",
                    "-i", str(video_path), "-i", str(mixed_wav),
                    "-map", "0:v:0", "-map", "1:a:0",
                    "-c:v", "copy",
                    "-c:a", "aac", "-b:a", "192k", "-ar", "48000",
                    "-movflags", "+faststart", "-shortest", str(out_mp4),
                ],
                check=True,
                capture_output=True,
            )

        out_mp4.replace(video_path)

    final_dur, final_audio, final_db = probe_media(video_path)
    if not final_audio or final_db is None or final_db <= -55.0:
        raise RuntimeError(f"Audio verification failed after mux (has_audio={final_audio}, max_db={final_db}).")
    return {
        "ok": True,
        "skipped": False,
        "voice": used_voice,
        "duration": round(final_dur, 2),
        "maxVolumeDb": round(final_db, 1),
    }


def main() -> int:
    raw = sys.stdin.read().strip()
    payload = json.loads(raw)
    result = mux_reel_voiceover(
        video_path=Path(payload["videoPath"]),
        script=str(payload.get("script") or ""),
        voice=str(payload.get("voice") or "hi-IN-SwaraNeural"),
        force=bool(payload.get("force", False)),
    )
    print(json.dumps(result))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
