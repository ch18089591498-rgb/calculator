"""生成应用图标：build/icon.ico、build/icon.png、src/renderer/assets/icon.png。

用法（需要 Pillow：python -m pip install pillow）：
    python scripts/make_icon.py

图标为 1024x1024 母版绘制后按各尺寸缩放：蓝色圆角方块 + 白色计算器 + 加减乘除按键。
"""

from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parent.parent
SIZE = 1024


def find_font(*names: str, size: int) -> ImageFont.FreeTypeFont:
    for name in names:
        path = Path(r"C:\Windows\Fonts") / name
        if path.exists():
            return ImageFont.truetype(str(path), size=size)
    return ImageFont.load_default(size=size)


def vertical_gradient(size: int, top: tuple[int, int, int], bottom: tuple[int, int, int]) -> Image.Image:
    grad = Image.new("RGBA", (size, size))
    draw = ImageDraw.Draw(grad)
    for y in range(size):
        t = y / (size - 1)
        color = tuple(round(top[i] * (1 - t) + bottom[i] * t) for i in range(3)) + (255,)
        draw.line([(0, y), (size, y)], fill=color)
    return grad


def rounded_mask(size: int, radius: int) -> Image.Image:
    mask = Image.new("L", (size, size), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, size - 1, size - 1], radius=radius, fill=255)
    return mask


def build_master() -> Image.Image:
    # 1. 蓝色渐变圆角底
    icon = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    gradient = vertical_gradient(SIZE, (66, 148, 255), (8, 76, 198))
    icon.paste(gradient, (0, 0), rounded_mask(SIZE, int(SIZE * 0.225)))

    # 顶部柔和高光，让底色更有层次
    sheen = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    ImageDraw.Draw(sheen).ellipse([-260, -620, SIZE + 260, 520], fill=(255, 255, 255, 34))
    icon = Image.alpha_composite(icon, Image.composite(sheen, Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0)), rounded_mask(SIZE, int(SIZE * 0.225))))

    # 2. 计算器白色机身（带投影）
    body_box = (212, 140, 812, 884)
    shadow = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    ImageDraw.Draw(shadow).rounded_rectangle([body_box[0], body_box[1] + 26, body_box[2], body_box[3] + 26], radius=96, fill=(4, 34, 96, 96))
    shadow = shadow.filter(ImageFilter.GaussianBlur(26))
    icon = Image.alpha_composite(icon, shadow)

    draw = ImageDraw.Draw(icon)
    draw.rounded_rectangle(body_box, radius=96, fill=(255, 255, 255, 255))

    # 3. 深色显示屏 + "1+1"
    screen_box = (272, 200, 752, 386)
    draw.rounded_rectangle(screen_box, radius=44, fill=(15, 39, 74, 255))
    screen_font = find_font("seguisb.ttf", "segoeuib.ttf", "arialbd.ttf", size=124)
    draw.text(((screen_box[0] + screen_box[2]) / 2, (screen_box[1] + screen_box[3]) / 2 - 4), "1+1", font=screen_font, fill=(234, 243, 255, 255), anchor="mm")

    # 4. 四个圆形按键：+ − × 和强调色的 =
    symbol_font = find_font("seguisb.ttf", "segoeuib.ttf", "arialbd.ttf", size=118)
    buttons = [
        ((352, 539), "+", (228, 237, 251, 255), (11, 79, 179, 255)),
        ((672, 539), "−", (228, 237, 251, 255), (11, 79, 179, 255)),
        ((352, 731), "×", (228, 237, 251, 255), (11, 79, 179, 255)),
        ((672, 731), "=", (27, 116, 228, 255), (255, 255, 255, 255)),
    ]
    radius = 82
    for (cx, cy), symbol, fill, text_fill in buttons:
        draw.ellipse([cx - radius, cy - radius, cx + radius, cy + radius], fill=fill)
        offset_y = -4 if symbol != "=" else -2
        draw.text((cx, cy + offset_y), symbol, font=symbol_font, fill=text_fill, anchor="mm")

    return icon


def main() -> None:
    master = build_master()
    build_dir = ROOT / "build"
    assets_dir = ROOT / "src" / "renderer" / "assets"
    build_dir.mkdir(exist_ok=True)
    assets_dir.mkdir(parents=True, exist_ok=True)

    master.resize((512, 512), Image.Resampling.LANCZOS).save(build_dir / "icon.png")
    master.resize((256, 256), Image.Resampling.LANCZOS).save(assets_dir / "icon.png")
    sizes = [(16, 16), (20, 20), (24, 24), (32, 32), (40, 40), (48, 48), (64, 64), (128, 128), (256, 256)]
    master.save(build_dir / "icon.ico", format="ICO", sizes=sizes)
    print("已生成:", build_dir / "icon.ico", build_dir / "icon.png", assets_dir / "icon.png")


if __name__ == "__main__":
    main()
