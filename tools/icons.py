from PIL import Image, ImageDraw
from pathlib import Path
import re
out = Path(__file__).resolve().parents[1] / 'extension'
theme = (out / "theme.css").read_text(encoding="utf8")
colors = dict(re.findall(r"--([\w-]+):\s*(#[0-9a-fA-F]{6});", theme))
im = Image.new("RGBA", (512,512))
draw = ImageDraw.Draw(im)
draw.rounded_rectangle((0,0,511,511),radius=88,fill=colors["accent"])
draw.rounded_rectangle((94,94,341,360),radius=36,outline=colors["rule"],width=28)
draw.rounded_rectangle((161,151,418,415),radius=36,fill=colors["paper"])
draw.polygon([(250,214),(250,352),(357,283)],fill=colors["accent"])
for size in [16,48,128]:
    im.resize((size,size),Image.Resampling.LANCZOS).save(out / f"icon{size}.png")
