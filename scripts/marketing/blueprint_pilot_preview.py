"""Offline, silent promotional draft, using the owner's existing public promo image.
Usage: python scripts/marketing/blueprint_pilot_preview.py cover.webp output.mp4
Requires Pillow, FFmpeg and DejaVu Sans. No provider calls or uploads.
"""
import argparse
import hashlib
from pathlib import Path
import subprocess
import tempfile
from PIL import Image, ImageDraw, ImageFont, ImageOps

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("asset", type=Path)
parser.add_argument("output", type=Path)
args = parser.parse_args()
raw = args.asset.read_bytes()
assert hashlib.sha1(b"blob " + str(len(raw)).encode() + b"\0" + raw).hexdigest() == "ab1353439aeed883711209cec5aa79dc8f196307", "Use the reviewed promotional artwork."
asset = Image.open(args.asset).convert("RGB")
W,H = 1080,1920
FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSans"
def font(size, bold=False): return ImageFont.truetype(FONT + ("-Bold.ttf" if bold else ".ttf"), size)
orange = "#FF893A"
cream = "#FFF5E9"
muted = "#C9BCAC"

# Burned-in readable text, no claims of income, automation outcomes or live pricing.
scenes = [
    (3, "Which task do you\nrepeat every day?", "Follow-ups. Replies. Reports.", "hook"),
    (5, "Start with\none process.", "Map the task → draft a workflow\n→ review.", "process"),
    (6, "Explore practical\nAI workflows.", "20 workflow guides", "cover"),
    (6, "Build your\nprompt library.", "50 AI prompts\n10 agent templates", "bundle"),
    (5, "Customize.\nReview. Repeat.", "10 n8n JSON starters\nSetup and separate tools\nmay be needed.", "bundle"),
    (5, "Explore the\ncomplete toolkit.", "ai-business-automation\n.prodxstore.com", "cover"),
]
def center(draw, text, y, size, color, bold=False):
    f = font(size,bold)
    box = draw.multiline_textbbox((0,0),text,font=f,spacing=16,align="center")
    assert box[2]-box[0] <= 900, (text,box)
    draw.multiline_text((W/2,y),text,fill=color,font=f,anchor="ma",align="center",spacing=16)
def card(image, draw, src, size, y):
    fitted = ImageOps.contain(src, size, Image.Resampling.LANCZOS)
    x=(W-fitted.width)//2
    draw.rounded_rectangle((x-12,y-12,x+fitted.width+12,y+fitted.height+12),radius=18,fill="#34291F",outline="#65462F",width=3)
    image.paste(fitted,(x,y))
def frame(idx, title, sub, kind):
    im=Image.new("RGB",(W,H),"#15120F"); d=ImageDraw.Draw(im)
    # understated orange line, content inside safe margins.
    d.rounded_rectangle((90,175,990,186),radius=5,fill=orange)
    center(d,"PRODX DIGITAL",222,36,orange,True)
    center(d,title,345,74,cream,True)
    if kind=="hook" or kind=="process":
        for i, label in enumerate(["01   Identify the task","02   Draft the workflow","03   Human review"]):
            y=690+i*160
            d.rounded_rectangle((130,y,950,y+125),radius=20,fill="#29221D",outline="#6D4C34",width=2)
            d.text((170,y+42),label,font=font(39,True),fill=cream)
    elif kind=="cover":
        # Only crop the actual ebook cover from the verified promo art.
        card(im,d,asset.crop((47,107,442,685)),(620,745),665)
    else:
        card(im,d,asset,(850,740),720)
    center(d,sub,1415 if sub.count("\n") > 1 else 1470,44,cream,False)
    center(d,"PROMOTIONAL DRAFT · NOT APPROVED",1667,29,muted,True)
    return im

args.output.parent.mkdir(parents=True,exist_ok=True)
with tempfile.TemporaryDirectory() as tmp:
    tmp=Path(tmp); clips=[]
    for i,(duration,title,sub,kind) in enumerate(scenes):
        png=tmp/f"{i}.png"; frame(i,title,sub,kind).save(png)
        clip=tmp/f"{i}.mp4"
        subprocess.run(["ffmpeg","-v","error","-y","-loop","1","-framerate","30","-i",str(png),"-t",str(duration),"-c:v","libx264","-preset","veryfast","-crf","19","-pix_fmt","yuv420p","-threads","2","-an",str(clip)],check=True)
        clips.append(clip)
    concat=tmp/"concat.txt"; concat.write_text("".join(f"file '{p.name}'\n" for p in clips))
    subprocess.run(["ffmpeg","-v","error","-y","-f","concat","-safe","0","-i",str(concat),"-c","copy","-movflags","+faststart",str(args.output.resolve())],check=True)
print(args.output)
