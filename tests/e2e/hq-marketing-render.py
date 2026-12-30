"""Exercise the M4 TypeScript manifest through the existing FFmpeg worker. No network."""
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
import {buildCreative, ROLES} from './hq/src/creative-orchestration.ts';
import {renderManifest} from './hq/src/marketing-render.ts';
const profile={...template('shubhodayam'),businessId:'fixture',release:'closed_beta',goal:'beta_recruitment',language:'te',audience:'Fixture',facts:'నమూనా సమాచారం',cta:'పరీక్షలో పాల్గొనండి',destination:'https://example.com'};
const item=buildCalendar(profile,'2026-12-31',[...CHANNELS])[0];
const creative=buildCreative({profile,item,kitId:'fixture',revision:'fixture',duration:30,hookId:'question',fact:profile.facts});
const manifest=renderManifest('11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222',creative,ROLES.map(role=>({role,mime:'image/png',size:100})),true);
console.log(JSON.stringify(manifest));
"""
manifest = json.loads(subprocess.check_output(["node","--input-type=module","-e",script],cwd=root))
with tempfile.TemporaryDirectory() as temp:
    work = Path(temp)
    sources = work / "inputs"
    sources.mkdir()
    destination = work / "output"
    destination.mkdir()
    colors = ["navy","green","maroon","purple","teal","orange"]
    for scene, color in zip(manifest["scenes"], colors):
        filename = Path(scene["path"]).name
        subprocess.run(["ffmpeg","-v","error","-f","lavfi","-i",f"color={color}:s=320x480","-frames:v","1","-threads","1",str(sources/filename)],check=True)
    phases=[]
    output, metadata=worker.compose(manifest,destination,lambda name,target:shutil.copyfile(sources/Path(name).name,target),lambda state,fraction:phases.append((state,fraction)),threading.Event())
    assert output.is_file() and output.stat().st_size>0
    assert (metadata["width"],metadata["height"],metadata["fps"],metadata["codec"]) == (1080,1920,30,"h264"),metadata
    assert abs(metadata["duration"]-30)<0.15,metadata
    assert metadata["audio"] is None,metadata
    assert phases[-1][0]=="validating"
    print(json.dumps(metadata,ensure_ascii=False))
