#!/usr/bin/env python3
"""
Converte os sprites gerados pelo Gemini em PIXEL ART RAIZ, leve e sem borrado:
  1. Detecta o passo real dos blocos de pixel da imagem original e amostra o
     miolo de cada célula (sem BOX averaging que borra olhos e contornos).
  2. Remove ruído isolado de 1px (despeckle preservando olhos/brilhos).
  3. Quantiza para paleta enxuta de 32 cores chapadas (Cerrado ao Entardecer)
     com contorno 1px #1b1422 limpo.
  4. Exporta TUDO em PNG indexado (mode="P", optimize=True) — super leve (~1KB/sprite, ~20KB/cenário).
"""

from __future__ import annotations

from collections import Counter
from pathlib import Path
import importlib.util
from PIL import Image, ImageDraw

OUT_BASE = Path(__file__).resolve().parent.parent / "outputs" / "prototipo-gemini"
RAW_DIR = OUT_BASE / "raw"
CRISP_DIR = OUT_BASE / "crisp"

spec = importlib.util.spec_from_file_location("base", Path(__file__).parent / "montar-prototipo-gemini.py")
base = importlib.util.module_from_spec(spec)
spec.loader.exec_module(base)

# Paleta enxuta de 32 cores chapadas (inspirada no outputs/escritorio.png)
PALETTE_32_HEX = [
    # 0: reservado p/ transparência nos sprites (preenchido com preto nos RGB)
    "#18121e",  # 1: contorno escuro / olhos
    "#2e2438",  # 2: sombra roxa / monitor escuro
    "#4c3a57",  # 3: parede fundo
    "#7a4b6e",  # 4: céu roxo
    "#c95d6b",  # 5: céu rosa
    "#e88754",  # 6: céu laranja
    "#f5be4f",  # 7: sol / ipê / amarelo
    "#f7f2e8",  # 8: branco puro (olho brilho, Congresso, papo tucano)
    # Madeiras / piso / mesas (5 tons limpos)
    "#4d281c",  # 9: madeira escura
    "#733e26",  # 10: madeira sombra
    "#995634",  # 11: madeira base
    "#c27846",  # 12: madeira clara
    "#e3aa6e",  # 13: madeira brilho / ripado
    # Terracota / tapete / cobogó
    "#7a2b28",  # 14: tapete sombra
    "#ad3e36",  # 15: tapete / terracota
    "#d66a47",  # 16: vaso / caneca
    # Verdes (plantas + tela código)
    "#1e4036",  # 17: tela fundo
    "#296649",  # 18: folha escura
    "#43965c",  # 19: folha base
    "#79c46c",  # 20: folha clara
    "#57d9a3",  # 21: código tela mint
    # Azuis (arara, detalhes)
    "#1e3d80",  # 22: azul escuro
    "#2f67d0",  # 23: azul base
    "#5fa0f2",  # 24: azul claro
    # Cinzas / concreto / monitor
    "#3e4759",  # 25: monitor borda
    "#69748a",  # 26: cinza médio
    "#aeb7c7",  # 27: concreto sombra
    # Pelagens quentes (maestro, capivara, onça, lontra, tamanduá)
    "#5c3420",  # 28: pelo escuro
    "#8c5432",  # 29: pelo marrom
    "#c77836",  # 30: pelo laranja / dourado
    "#e8c99b",  # 31: creme / focinho / barriga
]

PALETTE_RGB = [
    (int(h[1:3], 16), int(h[3:5], 16), int(h[5:7], 16)) for h in PALETTE_32_HEX
]


def nearest_idx(r: int, g: int, b: int) -> int:
    best_i = 0
    best_d = 10**9
    for i, (pr, pg, pb) in enumerate(PALETTE_RGB):
        dr = r - pr
        dg = g - pg
        db = b - pb
        d = dr * dr * 2 + dg * dg * 4 + db * db * 3
        if d < best_d:
            best_d = d
            best_i = i
    return best_i


def sample_crisp_grid(rgba: Image.Image, target_w: int, target_h: int) -> Image.Image:
    """
    Amostra o pixel dominante no miolo de cada célula (sem média/borrado!),
    preservando olhos escuros e brilhos brancos nítidos.
    """
    w, h = rgba.size
    px = rgba.load()
    out = Image.new("RGBA", (target_w, target_h), (0, 0, 0, 0))
    opx = out.load()

    cell_w = w / target_w
    cell_h = h / target_h

    for ty in range(target_h):
        y0 = int(ty * cell_h + cell_h * 0.22)
        y1 = max(y0 + 1, int((ty + 1) * cell_h - cell_h * 0.22))
        y1 = min(h, y1)
        for tx in range(target_w):
            x0 = int(tx * cell_w + cell_w * 0.22)
            x1 = max(x0 + 1, int((tx + 1) * cell_w - cell_w * 0.22))
            x1 = min(w, x1)

            opaque_idxs: list[int] = []
            total = 0
            # Amostra até 9 pontos no miolo da célula
            step_x = max(1, (x1 - x0) // 3)
            step_y = max(1, (y1 - y0) // 3)
            for sy in range(y0, y1, step_y):
                for sx in range(x0, x1, step_x):
                    total += 1
                    r, g, b, a = px[sx, sy]
                    if a >= 140:
                        opaque_idxs.append(nearest_idx(r, g, b))

            if len(opaque_idxs) * 2 >= total and opaque_idxs:
                # Escolhe a cor mais frequente no miolo (MODA, nunca média!)
                winner = Counter(opaque_idxs).most_common(1)[0][0]
                opx[tx, ty] = (*PALETTE_RGB[winner], 255)
    return out


def despeckle_preserve_eyes(img: Image.Image) -> Image.Image:
    """Remove pixels soltos de ruído (1px cercado por outra cor), preservando branco e contorno escuro."""
    w, h = img.size
    src = img.load()
    out = img.copy()
    dst = out.load()
    dark = PALETTE_RGB[0]
    white = PALETTE_RGB[7]

    for y in range(1, h - 1):
        for x in range(1, w - 1):
            c = src[x, y]
            if c[3] == 0:
                continue
            rgb = c[:3]
            # Nunca remove brilho branco do olho nem contorno/pupila escura
            if rgb == white or rgb == dark:
                continue
            neighbors = [src[x - 1, y], src[x + 1, y], src[x, y - 1], src[x, y + 1]]
            same = sum(1 for n in neighbors if n == c)
            if same == 0:
                opaque_n = [n for n in neighbors if n[3] == 255]
                if len(opaque_n) >= 3:
                    top_n, cnt = Counter(opaque_n).most_common(1)[0]
                    if cnt >= 2:
                        dst[x, y] = top_n
    return out


def add_clean_outline(img: Image.Image) -> Image.Image:
    w, h = img.size
    src = img.load()
    out = img.copy()
    dst = out.load()
    outline = (*PALETTE_RGB[0], 255)
    for y in range(h):
        for x in range(w):
            if src[x, y][3] == 0:
                for nx, ny in ((x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1)):
                    if 0 <= nx < w and 0 <= ny < h and src[nx, ny][3] == 255:
                        dst[x, y] = outline
                        break
    return out


def make_crisp_sprite(
    rgba: Image.Image,
    max_w: int,
    max_h: int,
    canvas_w: int | None = None,
    canvas_h: int | None = None,
    outline: bool = True,
) -> Image.Image:
    bbox = rgba.getbbox()
    if not bbox:
        return Image.new("RGBA", (canvas_w or max_w, canvas_h or max_h), (0, 0, 0, 0))
    crop = rgba.crop(bbox)
    pad = 2 if outline else 0
    scale = min((max_w - pad) / crop.width, (max_h - pad) / crop.height)
    nw = max(1, round(crop.width * scale))
    nh = max(1, round(crop.height * scale))

    sampled = sample_crisp_grid(crop, nw, nh)
    sampled = despeckle_preserve_eyes(sampled)

    cw = canvas_w or (nw + pad)
    ch = canvas_h or (nh + pad)
    canvas = Image.new("RGBA", (cw, ch), (0, 0, 0, 0))
    ox = (cw - nw) // 2
    oy = ch - nh - (1 if outline else 0)
    canvas.paste(sampled, (ox, max(0, oy)), sampled)
    if outline:
        canvas = add_clean_outline(canvas)
    return canvas


def save_indexed_rgba(img: Image.Image, path: Path) -> int:
    """Salva PNG indexado (mode='P') com índice 0 transparente — ultra leve!"""
    w, h = img.size
    px = img.load()
    pal_img = Image.new("P", (w, h), 0)
    # Monta tabela de 256*3 bytes: índice 0 = transparente, 1..31 = PALETTE_RGB
    flat_pal = [0, 0, 0]
    for r, g, b in PALETTE_RGB:
        flat_pal.extend([r, g, b])
    flat_pal.extend([0] * (256 * 3 - len(flat_pal)))
    pal_img.putpalette(flat_pal)

    color_to_idx = {rgb: i + 1 for i, rgb in enumerate(PALETTE_RGB)}
    ppx = pal_img.load()
    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            if a < 128:
                ppx[x, y] = 0
            else:
                idx = color_to_idx.get((r, g, b))
                if idx is None:
                    idx = nearest_idx(r, g, b) + 1
                ppx[x, y] = idx
    pal_img.save(path, "PNG", transparency=0, optimize=True)
    return path.stat().st_size


def save_indexed_rgb(img: Image.Image, path: Path) -> int:
    """Salva cenário RGB como PNG indexado de 31 cores — ultra leve!"""
    w, h = img.size
    px = img.convert("RGB").load()
    pal_img = Image.new("P", (w, h), 0)
    flat_pal = []
    for r, g, b in PALETTE_RGB:
        flat_pal.extend([r, g, b])
    flat_pal.extend([0] * (256 * 3 - len(flat_pal)))
    pal_img.putpalette(flat_pal)

    color_to_idx = {rgb: i for i, rgb in enumerate(PALETTE_RGB)}
    ppx = pal_img.load()
    for y in range(h):
        for x in range(w):
            c = px[x, y]
            idx = color_to_idx.get(c)
            if idx is None:
                idx = nearest_idx(*c)
            ppx[x, y] = idx
    pal_img.save(path, "PNG", optimize=True)
    return path.stat().st_size


def main() -> None:
    (CRISP_DIR / "bichinhos").mkdir(parents=True, exist_ok=True)
    (CRISP_DIR / "objetos").mkdir(parents=True, exist_ok=True)
    (CRISP_DIR / "pecas").mkdir(parents=True, exist_ok=True)

    # Grid nativo único 384x226 (escala 2x = 768x452, sem mixels)
    W, H = 384, 226

    # 1. Cenário amostrado por moda (sem borrado!)
    im_bg = Image.open(RAW_DIR / "cenario.jpg").convert("RGBA")
    bw, bh = im_bg.size
    new_w = round(bh * (W / H))
    left = (bw - new_w) // 2
    im_bg = im_bg.crop((left, 0, left + new_w, bh))
    bg_crisp = sample_crisp_grid(im_bg, W, H)
    bg_crisp = despeckle_preserve_eyes(bg_crisp)

    bg_768 = bg_crisp.convert("RGB").resize((768, 452), Image.Resampling.NEAREST)
    sz_bg = save_indexed_rgb(bg_768, CRISP_DIR / "cenario.png")
    print(f"[LEVE] cenario.png (768x452 indexado 31 cores): {sz_bg/1024:.1f} KB")

    # 2. Bichinhos: amostrados a 40x40 (ou 36x36) em grid nítido -> salvos em 64x64 (2x de 32x32!)
    # Espera: se o cenário é 384x226 (= 768x452 em 2x), então um bichinho de 32x32 no grid 384x226
    # tem EXATAMENTE 64x64 na escala 768x452 — ZERO mixels e super crocante!
    chars_grid: dict[str, Image.Image] = {}
    for name in ("maestro", "capivara", "arara-azul", "onca-pintada", "tucano", "tamandua", "lontra"):
        raw_c = base.remove_magenta_bg(Image.open(RAW_DIR / f"char-{name}.jpg"))
        # 32x32 no grid nativo = 64x64 no 768x452!
        sp32 = make_crisp_sprite(raw_c, 32, 32, canvas_w=32, canvas_h=32, outline=True)
        chars_grid[name] = sp32
        sp64 = sp32.resize((64, 64), Image.Resampling.NEAREST)
        sz = save_indexed_rgba(sp64, CRISP_DIR / "bichinhos" / f"{name}.png")
        print(f"[LEVE] bichinhos/{name}.png (64x64 indexado): {sz} bytes")

    # 3. Objetos no mesmo grid 384x226 (64x32 nativo = 128x64 no 768x452!)
    desk_raw = base.remove_magenta_bg(Image.open(RAW_DIR / "obj-mesa.jpg"))
    comp_raw = base.remove_magenta_bg(Image.open(RAW_DIR / "obj-computador.jpg"))
    comp_no_lamp = comp_raw.crop((0, 0, int(comp_raw.width * 0.60), comp_raw.height))
    plants_raw = base.remove_magenta_bg(Image.open(RAW_DIR / "obj-plantas.jpg"))
    adornos_raw = base.remove_magenta_bg(Image.open(RAW_DIR / "obj-adornos.jpg"))

    plant_boxes = base.extract_components(plants_raw, min_pixels=800)
    adorno_boxes = base.extract_components(adornos_raw, min_pixels=500)

    desk = make_crisp_sprite(desk_raw, 62, 30, outline=True)
    comp = make_crisp_sprite(comp_no_lamp, 20, 18, outline=True)
    comp_flip = comp.transpose(Image.Transpose.FLIP_LEFT_RIGHT)

    pl_costela = make_crisp_sprite(plants_raw.crop(plant_boxes[0]), 26, 34, outline=True)
    pl_espada = make_crisp_sprite(plants_raw.crop(plant_boxes[1]), 20, 32, outline=True)
    pl_samambaia = make_crisp_sprite(plants_raw.crop(plant_boxes[2]), 22, 24, outline=True)
    pl_mesa = make_crisp_sprite(plants_raw.crop(plant_boxes[2]), 13, 14, outline=True)

    caneca = make_crisp_sprite(adornos_raw.crop(adorno_boxes[0]), 9, 10, outline=True)
    cadernos = make_crisp_sprite(adornos_raw.crop(adorno_boxes[1]), 13, 10, outline=True)
    abajur = make_crisp_sprite(adornos_raw.crop(adorno_boxes[2]), 11, 15, outline=True)
    lapis = make_crisp_sprite(adornos_raw.crop(adorno_boxes[3]), 11, 13, outline=True)

    # Salva peças individuais em 2x (escala 768x452) indexadas para a simulação interativa
    for pname, pimg in (
        ("mesa", desk),
        ("computador", comp),
        ("planta-costela", pl_costela),
        ("planta-espada", pl_espada),
        ("planta-samambaia", pl_samambaia),
        ("planta-mesa", pl_mesa),
        ("adorno-caneca", caneca),
        ("adorno-cadernos", cadernos),
        ("adorno-abajur", abajur),
        ("adorno-lapis", lapis),
    ):
        p2x = pimg.resize((pimg.width * 2, pimg.height * 2), Image.Resampling.NEAREST)
        save_indexed_rgba(p2x, CRISP_DIR / "pecas" / f"{pname}.png")

    for oname, oraw in (("mesa", desk_raw), ("computador", comp_raw), ("plantas", plants_raw), ("adornos", adornos_raw)):
        sp64x32 = make_crisp_sprite(oraw, 64, 32, canvas_w=64, canvas_h=32, outline=True)
        sp128x64 = sp64x32.resize((128, 64), Image.Resampling.NEAREST)
        sz = save_indexed_rgba(sp128x64, CRISP_DIR / "objetos" / f"{oname}.png")
        print(f"[LEVE] objetos/{oname}.png (128x64 indexado): {sz} bytes")

    # 4. Montagem da cena no grid único 384x226 -> 768x452
    scene = bg_crisp.copy()
    draw_queue = []

    def draw_px_shadow(cx: int, cy: int, rx: int, ry: int) -> None:
        ov = Image.new("RGBA", scene.size, (0, 0, 0, 0))
        d = ImageDraw.Draw(ov)
        d.ellipse((cx - rx, cy - ry, cx + rx, cy + ry), fill=(24, 18, 30, 110))
        scene.alpha_composite(ov)

    def add_plant(img: Image.Image, cx: int, foot_y: int) -> None:
        def _draw():
            draw_px_shadow(cx, foot_y - 1, max(5, img.width // 3), 2)
            scene.alpha_composite(img, (cx - img.width // 2, foot_y - img.height))
        draw_queue.append((foot_y, _draw))

    def add_ws(animal: str, cx: int, foot_y: int, side: str, orn: Image.Image) -> None:
        def _draw():
            dw, dh = desk.size
            dx = cx - dw // 2
            dy = foot_y - dh
            draw_px_shadow(cx, foot_y - 1, dw // 2 - 2, 3)

            ch = chars_grid[animal]
            if side == "right":
                ch = ch.transpose(Image.Transpose.FLIP_LEFT_RIGHT)
            if side == "left":
                char_x = dx + 4
                c_img = comp_flip
                comp_x = dx + dw - c_img.width - 3
                orn_x = dx + 3
            else:
                char_x = dx + dw - ch.width - 4
                c_img = comp
                comp_x = dx + 3
                orn_x = dx + dw - orn.width - 3

            scene.alpha_composite(ch, (char_x, dy - 22))
            scene.alpha_composite(desk, (dx, dy))
            scene.alpha_composite(c_img, (comp_x, dy - c_img.height + 10))
            scene.alpha_composite(orn, (orn_x, dy - orn.height + 10))
        draw_queue.append((foot_y, _draw))

    def add_maestro(cx: int, foot_y: int) -> None:
        def _draw():
            m = chars_grid["maestro"]
            draw_px_shadow(cx, foot_y - 1, 11, 3)
            scene.alpha_composite(m, (cx - m.width // 2, foot_y - m.height))
        draw_queue.append((foot_y, _draw))

    add_plant(pl_costela, 66, 141)
    add_plant(pl_espada, 320, 141)
    add_plant(pl_samambaia, 21, 196)
    add_plant(pl_costela, 364, 206)

    add_ws("capivara", 114, 164, "left", caneca)
    add_ws("onca-pintada", 270, 164, "right", lapis)
    add_ws("tucano", 71, 191, "left", cadernos)
    add_ws("tamandua", 313, 191, "right", caneca)
    add_ws("arara-azul", 109, 218, "left", abajur)
    add_ws("lontra", 275, 218, "right", pl_mesa)
    add_maestro(192, 194)

    draw_queue.sort(key=lambda item: item[0])
    for _, fn in draw_queue:
        fn()

    scene_768 = scene.convert("RGB").resize((768, 452), Image.Resampling.NEAREST)
    sz_scene = save_indexed_rgb(scene_768, CRISP_DIR / "cena-crisp.png")
    scene_1536 = scene.convert("RGB").resize((1536, 904), Image.Resampling.NEAREST)
    scene_1536.save(CRISP_DIR / "cena-crisp-2x.png", "PNG", optimize=True)
    print(f"[LEVE] cena-crisp.png (768x452 indexado): {sz_scene/1024:.1f} KB")

    # 5. Catálogo em 4x das carinhas para inspecionar nitidez de olhos/focinhos
    cw_cat = 24 + len(chars_grid) * 144
    cat = Image.new("RGBA", (cw_cat, 190), (24, 20, 32, 255))
    d = ImageDraw.Draw(cat)
    d.text((24, 12), "CARINHAS EM GRID NATIVO 32x32 (amostragem por moda, exibidas em 4x = 128x128)", fill=(240, 232, 220, 255))
    for i, (name, sp) in enumerate(chars_grid.items()):
        x = 24 + i * 144
        y = 36
        base.draw_checker(cat, x, y, 128, 128, cell=8)
        cat.alpha_composite(sp.resize((128, 128), Image.Resampling.NEAREST), (x, y))
        d.text((x, y + 134), name, fill=(220, 212, 200, 255))
    cat.convert("RGB").save(CRISP_DIR / "catalogo-carinhas.png", "PNG")


if __name__ == "__main__":
    main()
