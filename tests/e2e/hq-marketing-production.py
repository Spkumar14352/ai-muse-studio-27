"""Offline 1080p M4C v2 worker acceptance with generated test images and tones."""
import importlib.util
import json
import shutil
import subprocess
import tempfile
import threading
from pathlib import Path

root = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location("worker", root / "workers/professional-render/worker.py")
worker = importlib.util.module_from_spec(spec)
spec.loader.exec_module(worker)

script = """
import {template} from './hq/src/marketing-profile.ts';
import {buildCalendar, CHANNELS} from './hq/src/campaign-intelligence.ts';
import {buildCreative, ROLES, draftSrt} from './hq/src/creative-orchestration.ts';
import {renderManifest} from './hq/src/marketing-render.ts';
import {DEFAULT_PRODUCTION} from './hq/src/marketing-production.ts';
const profile={...template('shubhodayam'),businessId:'fixture',release:'closed_beta',goal:'beta_recruitment',language:'te',audience:'Fixture',facts:'నమూనా సమాచారం',cta:'పరీక్షలో పాల్గొనండి',destination:'https://example.com'};
const creative=buildCreative({profile,item:buildCalendar(profile,'2026-12-31',[...CHANNELS])[0],kitId:'fixture',revision:'fixture',duration:30,hookId:'question',fact:profile.facts});
const owner='11111111-1111-4111-8111-111111111111',project='22222222-2222-4222-8222-222222222222';
const media=[...ROLES.map(role=>({role,mime:'image/png',size:100})),{role:'narration',mime:'audio/wav',size:100},{role:'music',mime:'audio/wav',size:100}];
const timed=renderManifest(owner,project,creative,media,true,{...DEFAULT_PRODUCTION,captions:'timed',srt:draftSrt(creative).replace('00:00:03,000','00:00:02,500'),musicRights:true});
const motion=renderManifest(owner,project,creative,media,true,{...DEFAULT_PRODUCTION,motion:'gentle',brandEndCard:true,musicRights:true});
console.log(JSON.stringify({timed,motion}));
"""
manifests = json.loads(subprocess.check_output(["node","--input-type=module","-e",script],cwd=root))
with tempfile.TemporaryDirectory() as temp:
    work = Path(temp)
    sources = work / "inputs"
    sources.mkdir()
    for scene in manifests["motion"]["scenes"]:
        filename=Path(scene["path"]).name
        subprocess.run(["ffmpeg","-v","error","-f","lavfi","-i","testsrc2=size=320x480:rate=1","-frames:v","1","-threads","1",str(sources/filename)],check=True)
    # Non-musical synthetic test tones; no network or provider services.
    for name,frequency,seconds in [("narration.wav",440,30),("music.wav",127,2)]:
        subprocess.run(["ffmpeg","-v","error","-f","lavfi","-i",f"sine=frequency={frequency}:duration={seconds}:sample_rate=48000","-c:a","pcm_s16le",str(sources/name)],check=True)
    for mode,manifest in manifests.items():
        destination=work/mode
        destination.mkdir()
        phases=[]
        output,metadata=worker.compose(manifest,destination,lambda name,target:shutil.copyfile(sources/Path(name).name,target),lambda state,fraction:phases.append((state,fraction)),threading.Event())
        assert output.is_file() and output.stat().st_size>0
        assert (metadata["width"],metadata["height"],metadata["fps"],metadata["codec"],metadata["audio"])==(1080,1920,30,"h264","aac"),metadata
        assert abs(metadata["duration"]-30)<0.15
        video=next(s for s in worker.probe(output,threading.Event())["streams"] if s["codec_type"]=="video")
        assert int(video["nb_frames"])==900,video
        assert -75<metadata["quality"]["peakDbfs"]<=0,metadata
        assert phases[-1][0]=="validating"
        print(mode,json.dumps(metadata,ensure_ascii=False),flush=True)
    # The updated worker must reject obvious narration/caption mismatch before encoding.
    assert manifests["timed"]["scenes"][0]["frames"]==75
    assert metadata["quality"]["timedCaptionBoundsChecked"] is False
    subprocess.run(["ffmpeg","-v","error","-y","-f","lavfi","-i","sine=frequency=440:duration=2:sample_rate=48000","-c:a","pcm_s16le",str(sources/"narration.wav")],check=True)
    dest=work/"invalid"
    dest.mkdir()
    try:
        worker.compose(manifests["timed"],dest,lambda name,target:shutil.copyfile(sources/Path(name).name,target),lambda *_:None,threading.Event())
        raise AssertionError("Short narration was not rejected")
    except worker.RenderError as err:
        assert "available audio timeline" in str(err),err
    print("short narration correctly rejected",flush=True)
