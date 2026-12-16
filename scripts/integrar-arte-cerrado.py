#!/usr/bin/env python3
"""
Integra os sprites pixel art raiz (indexados, 31 cores) de outputs/prototipo-gemini/crisp/
em src/renderer/assets/cerrado/, respeitando 100% os contratos de OfficeScene.tsx e cast.ts:
  - cenario.png: 1448x876 (miolo 768x452 em x=340, y=64 com extensão contínua de piso/paredes/teto)
  - mesa-0..5.png: 102x48 RGBA indexado (mesa + computador no lado interno + adorno variado)
  - <animal>.png + 4 poses (-esperando, -revisando, -bloqueado, -ocioso): 64x64 RGBA indexado
  - maestro-corpo.png (64x80) e maestro-andando.png (256x80, 4 frames)
"""

from __future__ import annotations

from pathlib import Path
import importlib.util
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
CRISP_DIR = ROOT / "outputs" / "prototipo-gemini" / "crisp"
ASSETS_DIR = ROOT / "src" / "renderer" / "assets" / "cerrado"

spec = importlib.util.spec_from_file_location("crisp", Path(__file__).parent / "pixelart-crisp.py")
crisp = importlib.util.module_from_spec(spec)
spec.loader.exec_module(crisp)

ALL_ANIMALS = [
    "maestro",
    "capivara",
    "arara-azul",
    "onca-pintada",
    "tucano",
    "tamandua",
    "lontra",
    "tatu-bola",
    "coruja",
    "mico-leao-dourado",
    "papagaio",
    "jabuti",
]


def build_extended_background() -> None:
    """Estende o cenário 768x452 (com plantas nos cantos) para 1448x876 (pad x=340, top=64, bottom=360)."""
    core = Image.open(CRISP_DIR / "cenario.png").convert("RGBA")

    # Coloca as 4 plantas de chão nos cantos do cenário 768x452
    for pname, cx, foot_y in (
        ("planta-costela", 132, 282),
        ("planta-espada", 640, 282),
        ("planta-samambaia", 42, 392),
        ("planta-costela", 728, 412),
    ):
        p = Image.open(CRISP_DIR / "pecas" / f"{pname}.png").convert("RGBA")
        ov = Image.new("RGBA", core.size, (0, 0, 0, 0))
        d = ImageDraw.Draw(ov)
        d.ellipse((cx - p.width // 3, foot_y - 6, cx + p.width // 3, foot_y + 2), fill=(24, 18, 30, 100))
        core.alpha_composite(ov)
        core.alpha_composite(p, (cx - p.width // 2, foot_y - p.height))

    core_rgb = core.convert("RGB")
    bg_w, bg_h = 1448, 876
    pad_x, pad_top = 340, 64
    ext = Image.new("RGB", (bg_w, bg_h), (46, 36, 56))

    # Cola o miolo 768x452
    ext.paste(core_rgb, (pad_x, pad_top))

    # Estende topo (teto) repetindo a primeira linha do miolo
    top_strip = core_rgb.crop((0, 0, 768, 2))
    for y in range(0, pad_top, 2):
        ext.paste(top_strip, (pad_x, y))

    # Estende base (piso de madeira) repetindo as últimas 24 linhas do piso em bloco
    bot_strip = core_rgb.crop((0, 452 - 24, 768, 452))
    for y in range(pad_top + 452, bg_h, 24):
        ext.paste(bot_strip, (pad_x, y))

    # Estende laterais esquerda e direita (ripado / cobogó / piso) espelhando/repetindo bordas
    left_col = ext.crop((pad_x, 0, pad_x + 32, bg_h))
    right_col = ext.crop((pad_x + 768 - 32, 0, pad_x + 768, bg_h))
    for x in range(pad_x - 32, -32, -32):
        ext.paste(left_col, (x, 0))
    for x in range(pad_x + 768, bg_w, 32):
        ext.paste(right_col, (x, 0))

    sz = crisp.save_indexed_rgb(ext, ASSETS_DIR / "cenario.png")
    print(f"[PROD] cenario.png (1448x876 indexado): {sz/1024:.1f} KB")


def build_desks() -> None:
    """Gera mesa-0..5.png (102x48 RGBA indexado) com monitor no lado direito (interno) + adorno variado."""
    mesa_base = Image.open(CRISP_DIR / "pecas" / "mesa.png").convert("RGBA")
    comp_base = Image.open(CRISP_DIR / "pecas" / "computador.png").convert("RGBA").transpose(Image.Transpose.FLIP_LEFT_RIGHT)

    # Redimensiona mesa para caber em 102x38 na base do canvas 102x48 (deixando 10px acima p/ monitor)
    mesa_s = mesa_base.resize((102, 40), Image.Resampling.NEAREST)
    comp_s = comp_base.resize((34, 28), Image.Resampling.NEAREST)

    ornaments = [
        "adorno-caneca",
        "adorno-cadernos",
        "adorno-abajur",
        "adorno-lapis",
        "planta-mesa",
        "adorno-caneca",
    ]
    for i, oname in enumerate(ornaments):
        canvas = Image.new("RGBA", (102, 48), (0, 0, 0, 0))
        canvas.alpha_composite(mesa_s, (0, 8))
        # Monitor no lado direito (interno), sem cobrir o rosto do animal que senta à esquerda!
        canvas.alpha_composite(comp_s, (102 - comp_s.width - 4, 0))
        orn = Image.open(CRISP_DIR / "pecas" / f"{oname}.png").convert("RGBA")
        # Ajusta altura do adorno para caber sobre o canto esquerdo da mesa
        ow = min(20, orn.width)
        oh = min(20, round(orn.height * (ow / max(1, orn.width))))
        orn_s = orn.resize((max(1, ow), max(1, oh)), Image.Resampling.NEAREST)
        canvas.alpha_composite(orn_s, (5, max(0, 16 - oh)))

        sz = crisp.save_indexed_rgba(canvas, ASSETS_DIR / f"mesa-{i}.png")
        print(f"[PROD] mesa-{i}.png (102x48 indexado): {sz} bytes")


def draw_pose_badge(img: Image.Image, pose: str) -> Image.Image:
    """Adiciona indicador pixel art discreto no canto superior direito para poses de atenção."""
    out = img.copy()
    if pose in ("trabalhando", "ocioso"):
        return out
    d = ImageDraw.Draw(out)
    bx, by = 48, 2
    # Moldura 14x14
    d.rectangle((bx, by, bx + 13, by + 13), fill=(24, 18, 30, 255))
    d.rectangle((bx + 2, by + 2, bx + 11, by + 11), fill=(247, 242, 232, 255))
    if pose == "esperando":
        c = (245, 190, 79, 255)
        d.rectangle((bx + 6, by + 3, bx + 7, by + 7), fill=c)
        d.rectangle((bx + 6, by + 9, bx + 7, by + 10), fill=c)
    elif pose == "bloqueado":
        c = (214, 106, 71, 255)
        d.rectangle((bx + 4, by + 4, bx + 5, by + 5), fill=c)
        d.rectangle((bx + 8, by + 4, bx + 9, by + 5), fill=c)
        d.rectangle((bx + 6, by + 6, bx + 7, by + 7), fill=c)
        d.rectangle((bx + 4, by + 8, bx + 5, by + 9), fill=c)
        d.rectangle((bx + 8, by + 8, bx + 9, by + 9), fill=c)
    elif pose == "revisando":
        c = (47, 103, 208, 255)
        d.rectangle((bx + 4, by + 4, bx + 8, by + 8), fill=c)
        d.rectangle((bx + 5, by + 5, bx + 7, by + 7), fill=(247, 242, 232, 255))
        d.rectangle((bx + 8, by + 8, bx + 10, by + 10), fill=c)
    return out


def build_animals() -> None:
    updated = []
    skipped = []
    for name in ALL_ANIMALS:
        src = CRISP_DIR / "bichinhos" / f"{name}.png"
        if not src.exists():
            skipped.append(name)
            continue
        base_img = Image.open(src).convert("RGBA")
        for pose in ("trabalhando", "esperando", "revisando", "bloqueado", "ocioso"):
            dst = ASSETS_DIR / (f"{name}.png" if pose == "trabalhando" else f"{name}-{pose}.png")
            posed = draw_pose_badge(base_img, pose)
            crisp.save_indexed_rgba(posed, dst)

        if name == "maestro":
            # maestro-corpo.png (64x80) e maestro-andando.png (256x80, 4 frames)
            body = Image.new("RGBA", (64, 80), (0, 0, 0, 0))
            body.alpha_composite(base_img, (0, 14))
            crisp.save_indexed_rgba(body, ASSETS_DIR / "maestro-corpo.png")

            walk = Image.new("RGBA", (256, 80), (0, 0, 0, 0))
            for f, dy in enumerate((14, 12, 14, 12)):
                walk.alpha_composite(base_img, (f * 64, dy))
            crisp.save_indexed_rgba(walk, ASSETS_DIR / "maestro-andando.png")

        updated.append(name)

    print(f"[PROD] Bichinhos atualizados ({len(updated)}): {', '.join(updated)}")
    if skipped:
        print(f"[PENDENTE] Aguardando reset da cota ({len(skipped)}): {', '.join(skipped)}")


def main() -> None:
    build_extended_background()
    build_desks()
    build_animals()


if __name__ == "__main__":
    main()
