"""
TFT UI untuk JK-BMS publisher: layar ILI9341 (luma.lcd) + touch XPT2046 + tombol fisik GPIO.

- Halaman per pack: Summary & Cells.
- Pindah halaman lewat tombol navigasi kiri/kanan (< / >) di layar, tombol fisik
  GPIO 27 (<) & GPIO 22 (>), geser (swipe), atau auto-rotate.
- Semua akses ke layar terjadi di thread UI sendiri; main loop cukup panggil
  set_packs() / set_error().
"""

import logging
import math
import os
import queue
import threading
import time
from typing import Any, Dict, List, Optional, Tuple

log = logging.getLogger("tft")


def _env_int(name: str, default: int) -> int:
    return int(os.environ.get(name, str(default)))


def _env_float(name: str, default: float) -> float:
    return float(os.environ.get(name, str(default)))


def _env_bool(name: str, default: bool) -> bool:
    return os.environ.get(name, "1" if default else "0") == "1"


# ------------------------------------------------------------------ config

TFT_ENABLED = _env_bool("TFT_ENABLED", True)
TFT_SPI_PORT = _env_int("TFT_SPI_PORT", 0)
TFT_SPI_DEVICE = _env_int("TFT_SPI_DEVICE", 0)
TFT_SPI_HZ = _env_int("TFT_SPI_HZ", 16_000_000)
TFT_GPIO_DC = _env_int("TFT_GPIO_DC", 2)
TFT_GPIO_RST = _env_int("TFT_GPIO_RST", 3)
# luma ili9341 hanya mendukung buffer 320x240; orientasi diatur lewat rotate:
#   0 / 2 = landscape 320x240, 1 / 3 = portrait 240x320
TFT_ROTATE = _env_int("TFT_ROTATE", 3)
FONT_PATH = os.environ.get(
    "TFT_FONT_PATH", "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
)

PAGE_INTERVAL = _env_float("TFT_PAGE_INTERVAL", 10)  # auto pindah halaman (detik)
MANUAL_HOLD = _env_float("TFT_MANUAL_HOLD", 30)  # jeda auto setelah navigasi manual
SLIDE_FRAMES = _env_int("TFT_SLIDE_FRAMES", 4)  # 0 = tanpa animasi geser

TOUCH_ENABLED = _env_bool("TOUCH_ENABLED", True)
TOUCH_SPI_PORT = _env_int("TOUCH_SPI_PORT", 0)
TOUCH_SPI_DEVICE = _env_int("TOUCH_SPI_DEVICE", 1)  # T_CS -> CE1 (GPIO7)
TOUCH_SPI_HZ = _env_int("TOUCH_SPI_HZ", 1_000_000)
TOUCH_Z_THRESHOLD = _env_int("TOUCH_Z_THRESHOLD", 400)
TOUCH_CAL = [int(v) for v in os.environ.get("TOUCH_CAL", "200,3900,200,3900").split(",")]
TOUCH_SWAP_XY = _env_bool("TOUCH_SWAP_XY", False)
TOUCH_INVERT_X = _env_bool("TOUCH_INVERT_X", False)
TOUCH_INVERT_Y = _env_bool("TOUCH_INVERT_Y", False)
TOUCH_SWIPE_MIN = _env_int("TOUCH_SWIPE_MIN", 40)  # px minimal dianggap geser
TOUCH_DEBUG = _env_bool("TOUCH_DEBUG", False)

# Tombol fisik (skema: external pull-up 1k ohm ke +3.3V, active-low ke GND, C 1uF)
BUTTONS_ENABLED = _env_bool("TFT_BUTTONS_ENABLED", True)
BTN_LEFT_GPIO = _env_int("TFT_BTN_LEFT_GPIO", 27)     # Navigasi kiri (<)
BTN_RIGHT_GPIO = _env_int("TFT_BTN_RIGHT_GPIO", 22)   # Navigasi kanan (>)
BTN_BOUNCE_TIME = _env_float("TFT_BTN_BOUNCE", 0.02)  # 20 ms (RC filter sudah ada di hardware)

try:
    from luma.core.interface.serial import spi
    from luma.lcd.device import ili9341
    LUMA_AVAILABLE = True
except ImportError:
    LUMA_AVAILABLE = False

try:
    from PIL import Image, ImageDraw, ImageFont
    PIL_AVAILABLE = True
except ImportError:
    PIL_AVAILABLE = False

try:
    from gpiozero import Button as GPIOButton
    GPIOZERO_AVAILABLE = True
except ImportError:
    GPIOZERO_AVAILABLE = False

# ------------------------------------------------------------------ palette

C_BG = (15, 20, 28)
C_HEADER = (26, 34, 46)
C_CARD = (23, 30, 41)
C_BORDER = (42, 54, 74)
C_BTN = (33, 44, 60)
C_BTN_DISABLED = (20, 26, 36)
C_LABEL = (140, 155, 175)
C_TEXT = (255, 255, 255)
C_MUTED = (180, 190, 200)
C_SOC = (0, 210, 255)
C_POWER = (255, 193, 7)
C_TEMP = (255, 133, 27)
C_DELTA = (255, 99, 132)
C_MIN = (75, 192, 192)
C_MAX = (153, 102, 255)
C_RED = (217, 83, 79)
C_GREEN = (92, 184, 92)
C_GRAY = (119, 119, 119)

NAV_H = 30    # tinggi area tombol navigasi bawah
NAV_BTN_W = 54  # lebar area sentuh tombol kiri/kanan


def status_of(current: float) -> Tuple[str, Tuple[int, int, int]]:
    if current > 0.1:
        return "DISCHARGE", C_RED
    if current < -0.1:
        return "CHARGE", C_GREEN
    return "IDLE", C_GRAY


# ------------------------------------------------------------------ renderer


class Renderer:
    """Menggambar halaman ke PIL Image dan mengirimnya ke layar."""

    MARGIN = 6
    HEADER_H = 34

    def __init__(self, device=None):
        self.device = device
        self._fonts: Dict[int, Any] = {}
        self.last_img = None

        if self.device is not None:
            return
        if not (LUMA_AVAILABLE and PIL_AVAILABLE):
            log.warning("[TFT] Library 'luma.lcd' atau 'Pillow' belum terinstall.")
            return
        try:
            serial_interface = spi(
                port=TFT_SPI_PORT,
                device=TFT_SPI_DEVICE,
                gpio_DC=TFT_GPIO_DC,
                gpio_RST=TFT_GPIO_RST,
                bus_speed_hz=TFT_SPI_HZ,
            )
            self.device = ili9341(serial_interface, width=320, height=240, rotate=TFT_ROTATE)
            log.info(
                "[TFT] ILI9341 siap: %dx%d (rotate=%d)",
                self.device.width, self.device.height, TFT_ROTATE,
            )
        except Exception as exc:
            log.warning("[TFT] Gagal membuka layar TFT: %s", exc)
            self.device = None

    @property
    def W(self) -> int:
        return self.device.width

    @property
    def H(self) -> int:
        return self.device.height

    def display(self, img):
        self.device.display(img)
        self.last_img = img

    # ---------------------------------------------------------- helpers

    def font(self, size: int):
        if size not in self._fonts:
            try:
                self._fonts[size] = ImageFont.truetype(FONT_PATH, size)
            except Exception:
                self._fonts[size] = ImageFont.load_default()
        return self._fonts[size]

    @staticmethod
    def text(draw, xy, txt, font, fill, anchor="la"):
        try:
            draw.text(xy, txt, font=font, fill=fill, anchor=anchor)
        except (ValueError, TypeError):  # font bitmap default tidak mendukung anchor
            draw.text(xy, txt, font=font, fill=fill)

    def fit_font(self, draw, txt: str, max_w: float, sizes=(20, 18, 16, 14, 12)):
        for s in sizes:
            f = self.font(s)
            try:
                if draw.textlength(txt, font=f) <= max_w:
                    return f
            except Exception:
                return f
        return self.font(sizes[-1])

    def new_canvas(self, bg=C_BG):
        img = Image.new("RGB", (self.W, self.H), bg)
        return img, ImageDraw.Draw(img)

    def header(self, draw, title: str, badge: str, badge_bg):
        W, m, hh = self.W, self.MARGIN, self.HEADER_H
        draw.rectangle((0, 0, W - 1, hh), fill=C_HEADER)
        self.text(draw, (m + 2, hh // 2), title, self.font(16), C_TEXT, "lm")
        f = self.font(11)
        bw = int(draw.textlength(badge, font=f)) + 16
        bx1, by0 = W - m, (hh - 20) // 2
        draw.rectangle((bx1 - bw, by0, bx1, by0 + 20), fill=badge_bg)
        self.text(draw, (bx1 - bw // 2, by0 + 10), badge, f, C_TEXT, "mm")

    def card(self, draw, box, label, value, color):
        x0, y0, x1, y1 = box
        draw.rectangle(box, fill=C_CARD, outline=C_BORDER)
        self.text(draw, (x0 + 8, y0 + 6), label, self.font(11), C_LABEL)
        f = self.fit_font(draw, value, (x1 - x0) - 16)
        self.text(draw, (x0 + 8, y0 + 24), value, f, color)

    def nav_bar(self, draw, idx: int, n: int):
        """Gambar tombol navigasi kiri (<), titik halaman, dan tombol kanan (>) di bawah."""
        W, H, m = self.W, self.H, self.MARGIN
        y0 = H - NAV_H + 2
        y1 = H - 3
        cy = (y0 + y1) // 2
        active = n > 1

        btn_fill = C_BTN if active else C_BTN_DISABLED
        btn_outline = C_SOC if active else C_BORDER
        txt_color = C_TEXT if active else C_GRAY
        f_btn = self.font(14)

        # Tombol Kiri (<)
        left_box = (m, y0, m + NAV_BTN_W, y1)
        draw.rectangle(left_box, fill=btn_fill, outline=btn_outline)
        self.text(draw, ((left_box[0] + left_box[2]) // 2, cy), "<", f_btn, txt_color, "mm")

        # Tombol Kanan (>)
        right_box = (W - m - NAV_BTN_W, y0, W - m, y1)
        draw.rectangle(right_box, fill=btn_fill, outline=btn_outline)
        self.text(draw, ((right_box[0] + right_box[2]) // 2, cy), ">", f_btn, txt_color, "mm")

        # Indikator titik halaman di tengah
        if n > 1:
            gap, r = 12, 3
            x = W // 2 - (n - 1) * gap // 2
            for i in range(n):
                c = C_SOC if i == idx else C_BORDER
                draw.ellipse((x - r, cy - r, x + r, cy + r), fill=c)
                x += gap
        else:
            self.text(draw, (W // 2, cy), "1 / 1", self.font(10), C_MUTED, "mm")

    @staticmethod
    def cell_stats(pack):
        cells = pack.get("cells", [])
        v = [c["voltage"] for c in cells]
        if not v:
            return cells, v, 0.0, 0.0, 0.0, 0.0
        return cells, v, sum(v), min(v), max(v), (max(v) - min(v)) * 1000

    # ---------------------------------------------------------- pages

    def render_summary(self, pack):
        img, draw = self.new_canvas()
        W, H, m = self.W, self.H, self.MARGIN
        portrait = H > W
        bottom = H - NAV_H

        soc = pack.get("soc")
        curr = pack.get("current") or 0.0
        pwr = pack.get("power") or 0.0
        temp = pack.get("temperature")
        cells, volts, v_tot, v_min, v_max, delta_mv = self.cell_stats(pack)
        status_str, status_bg = status_of(curr)

        self.header(draw, f"PACK #{pack.get('index', 1)}", status_str, status_bg)

        # SOC bar
        y = self.HEADER_H + m
        bar_h = 14
        f_soc = self.font(13)
        lbl_w = int(draw.textlength("SOC 100%", font=f_soc)) + 6
        bar_x1 = W - m - lbl_w
        draw.rectangle((m, y, bar_x1, y + bar_h), fill=C_CARD, outline=C_BORDER)
        if soc is not None:
            fill_w = int((bar_x1 - m - 2) * max(0, min(100, soc)) / 100)
            if fill_w > 0:
                draw.rectangle((m + 1, y + 1, m + 1 + fill_w, y + bar_h - 1), fill=C_SOC)
        soc_txt = f"{soc}%" if soc is not None else "--%"
        self.text(draw, (W - m, y + bar_h // 2), f"SOC {soc_txt}", f_soc, C_SOC, "rm")
        y += bar_h + m

        # Cards 2x2
        footer_h = 42
        chart_h = 54 if portrait else 0
        reserved = footer_h + m + (chart_h + m if chart_h else 0)
        ch = min(68, (bottom - y - reserved - m) // 2)
        cw = (W - 3 * m) // 2
        xa, xb = m, 2 * m + cw
        t_str = f"{temp:.1f} °C" if temp is not None else "N/A"
        self.card(draw, (xa, y, xa + cw, y + ch), "TOTAL VOLTAGE", f"{v_tot:.2f} V", C_TEXT)
        self.card(draw, (xb, y, xb + cw, y + ch), "CURRENT", f"{curr:+.2f} A", status_bg)
        y2 = y + ch + m
        self.card(draw, (xa, y2, xa + cw, y2 + ch), "POWER", f"{pwr:.1f} W", C_POWER)
        self.card(draw, (xb, y2, xb + cw, y2 + ch), "TEMPERATURE", t_str, C_TEMP)
        y = y2 + ch + m

        # Ringkasan cell
        draw.rectangle((m, y, W - m, y + footer_h), fill=C_CARD, outline=C_BORDER)
        if volts:
            fc = self.font(12)
            self.text(draw, (xa + 8, y + 5), f"Cells: {len(cells)}S", fc, C_MUTED)
            self.text(draw, (xb + 8, y + 5), f"Δ {delta_mv:.0f} mV", fc, C_DELTA)
            self.text(draw, (xa + 8, y + 23), f"Min {v_min:.3f} V", fc, C_MIN)
            self.text(draw, (xb + 8, y + 23), f"Max {v_max:.3f} V", fc, C_MAX)
        y += footer_h + m

        if chart_h and volts and (bottom - y) >= 24:
            self.cell_chart(draw, (m, y, W - m, bottom - 2), volts, v_min, v_max)
        return img

    def cell_chart(self, draw, box, voltages, v_min, v_max):
        x0, y0, x1, y1 = box
        draw.rectangle(box, fill=C_CARD, outline=C_BORDER)
        n = len(voltages)
        inner_w, inner_h = (x1 - x0) - 8, (y1 - y0) - 10
        slot = inner_w / n
        gap = 1 if slot >= 4 else 0
        lo = v_min - 0.005
        span = max(v_max - lo, 0.020)  # min 20 mV agar batang tidak "loncat"
        for i, v in enumerate(voltages):
            h = max(2, int(inner_h * (v - lo) / span))
            bx0 = int(x0 + 4 + i * slot)
            bx1 = int(x0 + 4 + (i + 1) * slot) - gap - 1
            color = C_MAX if v == v_max else C_MIN if v == v_min else C_SOC
            draw.rectangle((bx0, y1 - 5 - h, max(bx0, bx1), y1 - 5), fill=color)

    def render_cells(self, pack):
        img, draw = self.new_canvas()
        W, H, m = self.W, self.H, self.MARGIN
        portrait = H > W
        bottom = H - NAV_H
        cells, volts, _, v_min, v_max, delta_mv = self.cell_stats(pack)

        self.header(
            draw,
            f"PACK #{pack.get('index', 1)}",
            f"{len(cells)}S  Δ {delta_mv:.0f} mV",
            C_BORDER,
        )
        if not cells:
            self.text(draw, (W // 2, bottom // 2), "Belum ada data cell", self.font(14), C_MUTED, "mm")
            return img

        gap = 4
        y0 = self.HEADER_H + m
        avail_h = bottom - y0
        max_rows = max(1, (avail_h + gap) // (24 + gap))
        base_cols = 3 if portrait else 4
        cols = max(base_cols, math.ceil(len(cells) / max_rows))
        rows = math.ceil(len(cells) / cols)
        bw = (W - 2 * m - (cols - 1) * gap) / cols
        bh = min(40, (avail_h - (rows - 1) * gap) / rows)

        lo = v_min - 0.005
        span = max(v_max - lo, 0.020)
        f_lbl = self.font(10)
        for i, c in enumerate(cells):
            v = c["voltage"]
            x = m + (i % cols) * (bw + gap)
            y = y0 + (i // cols) * (bh + gap)
            box = (int(x), int(y), int(x + bw), int(y + bh))
            if v == v_max:
                color, outline = C_MAX, C_MAX
            elif v == v_min:
                color, outline = C_MIN, C_MIN
            else:
                color, outline = C_TEXT, C_BORDER
            draw.rectangle(box, fill=C_CARD, outline=outline)
            # bar level di dasar kotak
            lvl = max(0.05, min(1.0, (v - lo) / span))
            draw.rectangle(
                (box[0] + 2, box[3] - 4, box[0] + 2 + int((bw - 4) * lvl), box[3] - 2),
                fill=C_SOC if outline == C_BORDER else outline,
            )
            self.text(draw, (box[0] + 4, box[1] + 3), f"C{c['index']}", f_lbl, C_LABEL)
            val = f"{v:.3f}"
            f_val = self.fit_font(draw, val, bw - 30, sizes=(15, 14, 13, 12, 11, 10))
            self.text(draw, (box[2] - 4, (box[1] + box[3]) // 2 - 1), val, f_val, color, "rm")
        return img

    def render_error(self, message: str):
        img, draw = self.new_canvas()
        W, H = self.W, self.H
        center_y = (self.HEADER_H + (H - NAV_H)) // 2
        draw.rectangle((0, 0, W - 1, self.HEADER_H), fill=C_RED)
        self.text(draw, (W // 2, self.HEADER_H // 2), "BMS OFFLINE", self.font(16), C_TEXT, "mm")
        self.text(draw, (W // 2, center_y - 14), "Status koneksi serial:", self.font(12), C_MUTED, "mm")
        f = self.fit_font(draw, message, W - 16, sizes=(18, 16, 14, 12))
        self.text(draw, (W // 2, center_y + 12), message, f, C_DELTA, "mm")
        return img


# ------------------------------------------------------------------ touch


class XPT2046:
    """Driver minimal XPT2046 lewat spidev (polling tekanan, IRQ tidak wajib)."""

    def __init__(self, width: int, height: int):
        import spidev  # ikut terinstall bersama luma.core

        self.W, self.H = width, height
        self.spi = spidev.SpiDev()
        self.spi.open(TOUCH_SPI_PORT, TOUCH_SPI_DEVICE)
        self.spi.max_speed_hz = TOUCH_SPI_HZ
        self.spi.mode = 0

    def _read(self, cmd: int) -> int:
        r = self.spi.xfer2([cmd, 0, 0])
        return ((r[1] << 8) | r[2]) >> 3

    def read(self) -> Optional[Tuple[int, int, int, int]]:
        """Return (x, y, raw_x, raw_y) di koordinat layar, atau None jika tidak disentuh."""
        z1 = self._read(0xB1)
        z2 = self._read(0xC1)
        z = z1 + 4095 - z2
        if z < TOUCH_Z_THRESHOLD:
            self._read(0xD0)  # power down
            return None
        xs = sorted(self._read(0xD1) for _ in range(5))
        ys = sorted(self._read(0x91) for _ in range(5))
        self._read(0xD0)
        rx, ry = xs[2], ys[2]  # median
        x, y = self._map(rx, ry)
        return x, y, rx, ry

    def _map(self, rx: int, ry: int) -> Tuple[int, int]:
        xmin, xmax, ymin, ymax = TOUCH_CAL
        nx = min(1.0, max(0.0, (rx - xmin) / float(xmax - xmin)))
        ny = min(1.0, max(0.0, (ry - ymin) / float(ymax - ymin)))
        if TOUCH_SWAP_XY:
            nx, ny = ny, nx
        if TOUCH_INVERT_X:
            nx = 1 - nx
        if TOUCH_INVERT_Y:
            ny = 1 - ny
        return int(nx * (self.W - 1)), int(ny * (self.H - 1))

    def close(self):
        try:
            self.spi.close()
        except Exception:
            pass


class TouchThread(threading.Thread):
    """Polling touch -> event ('down', pt) / ('tap', pt) / ('swipe', +1|-1) ke queue."""

    def __init__(self, touch: XPT2046, events: "queue.Queue"):
        super().__init__(daemon=True, name="tft-touch")
        self.touch = touch
        self.events = events
        self.stop_evt = threading.Event()

    def run(self):
        down = False
        start = last = (0, 0)
        miss = 0
        while not self.stop_evt.is_set():
            try:
                res = self.touch.read()
            except Exception as exc:
                log.warning("[TOUCH] read error: %s", exc)
                self.stop_evt.wait(1.0)
                continue

            if res:
                pt = (res[0], res[1])
                if not down:
                    down, start, miss = True, pt, 0
                    self.events.put(("down", pt))
                    if TOUCH_DEBUG:
                        log.info("[TOUCH] down raw=(%d,%d) -> layar=(%d,%d)", res[2], res[3], *pt)
                last, miss = pt, 0
            elif down:
                miss += 1
                if miss >= 3:  # debounce lepas jari (~60 ms)
                    down = False
                    dx, dy = last[0] - start[0], last[1] - start[1]
                    if abs(dx) >= TOUCH_SWIPE_MIN and abs(dx) > abs(dy) * 1.2:
                        # geser ke kiri (dx<0) = halaman berikutnya, seperti di HP
                        self.events.put(("swipe", 1 if dx < 0 else -1))
                        gesture = "swipe-left" if dx < 0 else "swipe-right"
                    else:
                        self.events.put(("tap", start))
                        gesture = "tap"
                    if TOUCH_DEBUG:
                        log.info("[TOUCH] up dx=%d dy=%d -> %s", dx, dy, gesture)
            self.stop_evt.wait(0.02)

    def stop(self):
        self.stop_evt.set()


# ------------------------------------------------------------------ UI thread


class TFTUI(threading.Thread):
    def __init__(self):
        super().__init__(daemon=True, name="tft-ui")
        self.r = Renderer()
        self.events: "queue.Queue" = queue.Queue()
        self._lock = threading.Lock()
        self._packs: List[Dict[str, Any]] = []
        self._error: Optional[str] = None
        self._version = 0
        self._stop_evt = threading.Event()
        self.touch: Optional[XPT2046] = None
        self.touch_thread: Optional[TouchThread] = None
        self._btn_left = None
        self._btn_right = None

        if not self.ok:
            return

        # 1. Inisialisasi Touch XPT2046
        if TOUCH_ENABLED:
            try:
                self.touch = XPT2046(self.r.W, self.r.H)
                self.touch_thread = TouchThread(self.touch, self.events)
                log.info("[TOUCH] XPT2046 aktif di spidev%d.%d", TOUCH_SPI_PORT, TOUCH_SPI_DEVICE)
            except Exception as exc:
                log.warning("[TOUCH] Gagal membuka touch XPT2046: %s", exc)

        # 2. Inisialisasi Tombol Fisik GPIO 27 (Kiri) & GPIO 22 (Kanan)
        if BUTTONS_ENABLED:
            if not GPIOZERO_AVAILABLE:
                log.warning("[BTN] Library 'gpiozero' tidak tersedia; tombol fisik dinonaktifkan.")
            else:
                try:
                    # pull_up=None karena hardware sudah memakai resistor pull-up 1k ohm ke +3.3V
                    # active_state=False karena tombol menghubungkan pin ke GND saat ditekan
                    self._btn_left = GPIOButton(
                        BTN_LEFT_GPIO,
                        pull_up=None,
                        active_state=False,
                        bounce_time=BTN_BOUNCE_TIME,
                    )
                    self._btn_right = GPIOButton(
                        BTN_RIGHT_GPIO,
                        pull_up=None,
                        active_state=False,
                        bounce_time=BTN_BOUNCE_TIME,
                    )
                    self._btn_left.when_pressed = lambda: self.events.put(("nav", -1))
                    self._btn_right.when_pressed = lambda: self.events.put(("nav", 1))
                    log.info(
                        "[BTN] Tombol fisik aktif di GPIO %d (<) dan GPIO %d (>)",
                        BTN_LEFT_GPIO,
                        BTN_RIGHT_GPIO,
                    )
                except Exception as exc:
                    log.warning("[BTN] Gagal inisialisasi tombol GPIO: %s", exc)

    @property
    def ok(self) -> bool:
        return self.r.device is not None

    # ---------------------------------------------------------- API untuk main loop

    def set_packs(self, packs: List[Dict[str, Any]]):
        with self._lock:
            self._packs = list(packs)
            self._error = None
            self._version += 1

    def set_error(self, message: str):
        with self._lock:
            self._error = message
            self._packs = []
            self._version += 1

    def start(self):
        if self.touch_thread:
            self.touch_thread.start()
        super().start()

    def stop(self):
        self._stop_evt.set()
        if self.touch_thread:
            self.touch_thread.stop()
            self.touch_thread.join(timeout=1)
        if self.is_alive():
            self.join(timeout=2)
        if self.touch:
            self.touch.close()
        for btn in (self._btn_left, self._btn_right):
            if btn is not None:
                try:
                    btn.close()
                except Exception:
                    pass

    # ---------------------------------------------------------- internals

    def _pages(self) -> List[Tuple[str, Any]]:
        with self._lock:
            packs, err = list(self._packs), self._error
        if not packs:
            return [("error", err or "Menunggu data BMS...")]
        pages: List[Tuple[str, Any]] = []
        for p in packs:
            pages += [("summary", p), ("cells", p)]
        return pages

    def _render_page(self, pages, idx: int):
        kind, data = pages[idx]
        if kind == "summary":
            img = self.r.render_summary(data)
        elif kind == "cells":
            img = self.r.render_cells(data)
        else:
            img = self.r.render_error(data)
        self.r.nav_bar(ImageDraw.Draw(img), idx, len(pages))
        return img

    def _slide_to(self, new_img, direction: int):
        old = self.r.last_img
        if old is None or SLIDE_FRAMES <= 0:
            self.r.display(new_img)
            return
        W, H = self.r.W, self.r.H
        for k in range(1, SLIDE_FRAMES):
            p = 1 - (1 - k / SLIDE_FRAMES) ** 3  # ease-out cubic
            off = int(W * p)
            frame = Image.new("RGB", (W, H), C_BG)
            frame.paste(old, (-direction * off, 0))
            frame.paste(new_img, (direction * (W - off), 0))
            self.r.display(frame)
        self.r.display(new_img)

    def _nav_direction_from_tap(self, pt: Tuple[int, int]) -> int:
        """Cek apakah titik sentuh mengenai tombol navigasi kiri (-1) atau kanan (+1)."""
        x, y = pt
        W, H = self.r.W, self.r.H
        # Area sentuh diperluas sedikit ke atas (NAV_H + 8 px) agar mudah ditekan jari
        if y >= H - (NAV_H + 8):
            hit_w = NAV_BTN_W + 16
            if x <= hit_w:
                return -1
            if x >= W - hit_w:
                return 1
        return 0

    def run(self):
        page_idx = 0
        now = time.monotonic()
        next_auto = now + PAGE_INTERVAL
        seen_version = -1

        while not self._stop_evt.is_set():
            try:
                now = time.monotonic()

                # --- event touch (tap & swipe) & tombol fisik GPIO
                while True:
                    try:
                        kind, val = self.events.get_nowait()
                    except queue.Empty:
                        break

                    direction = 0
                    if kind in ("swipe", "nav"):
                        direction = val
                    elif kind == "tap":
                        direction = self._nav_direction_from_tap(val)

                    if direction != 0:
                        pages = self._pages()
                        if len(pages) > 1:
                            page_idx = (page_idx + direction) % len(pages)
                            self._slide_to(self._render_page(pages, page_idx), direction)
                            seen_version = self._version
                            next_auto = time.monotonic() + MANUAL_HOLD

                # --- render halaman baterai
                pages = self._pages()
                page_idx %= len(pages)
                if now >= next_auto:
                    next_auto = now + PAGE_INTERVAL
                    if len(pages) > 1:
                        page_idx = (page_idx + 1) % len(pages)
                        self._slide_to(self._render_page(pages, page_idx), 1)
                        seen_version = self._version
                        continue
                if self._version != seen_version:
                    seen_version = self._version
                    self.r.display(self._render_page(pages, page_idx))
                self._stop_evt.wait(0.03)

            except Exception as exc:
                log.warning("[TFT] render gagal: %s", exc)
                self._stop_evt.wait(1.0)