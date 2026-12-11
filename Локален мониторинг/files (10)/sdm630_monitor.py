# -*- coding: utf-8 -*-
"""
SDM630 МОНИТОР v3
==================
Стартира се със СТАРТ.bat (или като SDM630Monitor.exe след опаковане).
Табло: http://localhost:8630

Ново във v3:
  - Дневна/месечна статистика на енергията с изчисление в лв
    по двутарифна цена (дневна/нощна, настройва се от таблото)
  - Аларми с прагове (P, U, cos φ, THD-I) - банер, звук и
    браузърни известия; запис в alarms.csv
  - Всички настройки се пазят в settings.json до програмата
"""

import csv
import json
import math
import os
import random
import struct
import sys
import threading
import time
import webbrowser
from collections import deque
from datetime import date, datetime

try:
    from flask import Flask, jsonify, Response, send_file, request
    from pymodbus.client import ModbusSerialClient
    from serial.tools import list_ports
except ImportError:
    print("Липсват библиотеки. Стартирай през СТАРТ.bat - той ги инсталира сам.")
    input("Enter за изход...")
    sys.exit(1)

# при .exe (PyInstaller) файловете стоят до изпълнимия файл
BASE = os.path.dirname(os.path.abspath(
    sys.executable if getattr(sys, "frozen", False) else __file__))

READ_PERIOD = 2.0
LOG_PERIOD = 10.0
HISTORY_LEN = 900
WEB_PORT = 8630
LOG_FILE = os.path.join(BASE, "sdm630_log.csv")
ALARM_FILE = os.path.join(BASE, "alarms.csv")
SETTINGS_FILE = os.path.join(BASE, "settings.json")
DAYS_FILE = os.path.join(BASE, "energy_days.json")

DEFAULT_SETTINGS = {
    "price_day": 0.22, "price_night": 0.12,     # лв/kWh без ДДС - смени с твоите
    "day_from": 6, "day_to": 22,                # дневна тарифа 06:00-22:00
    "vat": 20,                                   # ДДС %
    "al_on": True, "al_pmax": 20000,             # праг P, W
    "al_umin": 207, "al_umax": 253,              # прагове U, V
    "al_pfmin": 0.85, "al_thdimax": 20,          # cos φ и THD-I %
}

app = Flask(__name__)
state = {"connected": False, "ts": 0, "data": {}, "mode": "търсене...", "info": ""}
history = deque(maxlen=HISTORY_LEN)
lock = threading.Lock()


def load_json(path, default):
    try:
        with open(path, encoding="utf-8") as f:
            d = json.load(f)
            if isinstance(default, dict):
                return {**default, **d}
            return d
    except Exception:
        return dict(default) if isinstance(default, dict) else default


def save_json(path, obj):
    try:
        with open(path, "w", encoding="utf-8") as f:
            json.dump(obj, f, ensure_ascii=False, indent=1)
    except Exception:
        pass


settings = load_json(SETTINGS_FILE, DEFAULT_SETTINGS)
energy_days = load_json(DAYS_FILE, {})   # {"2026-08-22": {"d":kWh,"n":kWh,"exp":kWh}}

BLOCKS = [(0, 12), (12, 12), (24, 12), (52, 12), (70, 10),
          (84, 6), (100, 8), (200, 8), (224, 2), (234, 12), (342, 2)]
KEYMAP = {
    0: "u1", 2: "u2", 4: "u3", 6: "i1", 8: "i2", 10: "i3",
    12: "p1", 14: "p2", 16: "p3", 18: "s1", 20: "s2", 22: "s3",
    24: "q1", 26: "q2", 28: "q3", 30: "pf1", 32: "pf2", 34: "pf3",
    52: "ptot", 56: "stot", 60: "qtot", 62: "pftot", 70: "freq",
    72: "e_imp", 74: "e_exp", 76: "eq_imp", 78: "eq_exp",
    84: "p_dmd", 86: "p_dmd_max",
    100: "s_dmd", 102: "s_dmd_max", 104: "in_dmd", 106: "in_dmd_max",
    200: "u12", 202: "u23", 204: "u31",
    224: "i_n", 234: "thdu1", 236: "thdu2", 238: "thdu3",
    240: "thdi1", 242: "thdi2", 244: "thdi3", 342: "e_tot",
}


# ---------------- ЧЕТЕНЕ ОТ МЕТЪРА ----------------

def probe(port, baud, par, adr):
    try:
        c = ModbusSerialClient(port=port, baudrate=baud, bytesize=8,
                               parity=par, stopbits=1, timeout=0.4)
        if not c.connect():
            return False
        rr = c.read_input_registers(address=0, count=2, slave=adr)
        c.close()
        return rr is not None and not rr.isError()
    except Exception:
        return False


def find_meter():
    ports = [p.device for p in list_ports.comports()]
    combos = [(9600, "N"), (9600, "E"), (19200, "N"), (2400, "N"),
              (4800, "N"), (38400, "N"), (9600, "O")]
    for port in ports:
        for baud, par in combos:
            for adr in (1, 2, 3):
                with lock:
                    state["mode"] = "търсене..."
                    state["info"] = f"проба: {port} {baud} {par} адрес {adr}"
                if probe(port, baud, par, adr):
                    return port, baud, par, adr
    return None


def push_history(d):
    history.append((time.time(), d.get("ptot", 0),
                    d.get("u1", 0), d.get("u2", 0), d.get("u3", 0),
                    d.get("i1", 0), d.get("i2", 0), d.get("i3", 0),
                    d.get("pftot", 0), d.get("freq", 0)))


def demo_reader():
    e_imp, e_exp, p_dmd_max = 12437.5, 8221.3, 0
    t0 = time.time()
    with lock:
        state["mode"] = "ДЕМО"
        state["info"] = "метър не е открит - симулирани данни"
    while True:
        t = time.time() - t0
        base_p = 4200 + 2500 * math.sin(t / 60) + random.uniform(-150, 150)
        d = {}
        for ph in (1, 2, 3):
            d[f"u{ph}"] = 230 + 3 * math.sin(t / 30 + ph) + random.uniform(-0.8, 0.8)
            p = max(base_p / 3 + random.uniform(-200, 200), 50)
            d[f"p{ph}"] = p
            d[f"pf{ph}"] = min(0.99, 0.92 + random.uniform(-0.03, 0.03))
            d[f"q{ph}"] = p * math.tan(math.acos(d[f"pf{ph}"]))
            d[f"s{ph}"] = p / d[f"pf{ph}"]
            d[f"i{ph}"] = d[f"s{ph}"] / d[f"u{ph}"]
            d[f"thdu{ph}"] = 1.8 + random.uniform(-0.3, 0.5)
            d[f"thdi{ph}"] = 4.5 + random.uniform(-1, 2)
        d["u12"] = (d["u1"] + d["u2"]) * math.sqrt(3) / 2
        d["u23"] = (d["u2"] + d["u3"]) * math.sqrt(3) / 2
        d["u31"] = (d["u3"] + d["u1"]) * math.sqrt(3) / 2
        d["ptot"] = d["p1"] + d["p2"] + d["p3"]
        d["qtot"] = d["q1"] + d["q2"] + d["q3"]
        d["stot"] = d["s1"] + d["s2"] + d["s3"]
        d["pftot"] = d["ptot"] / d["stot"]
        d["freq"] = 50.0 + random.uniform(-0.02, 0.02)
        d["i_n"] = abs(d["i1"] - d["i2"]) * 0.3 + random.uniform(0, 0.4)
        d["p_dmd"] = d["ptot"] * 0.97
        p_dmd_max = max(p_dmd_max, d["p_dmd"])
        d["p_dmd_max"] = p_dmd_max
        e_imp += d["ptot"] * READ_PERIOD / 3.6e6 * 200   # демо: ускорено броене
        d["e_imp"], d["e_exp"], d["e_tot"] = e_imp, e_exp, e_imp + e_exp
        with lock:
            state.update(connected=True, ts=time.time(), data=d)
            push_history(d)
        time.sleep(READ_PERIOD)


def modbus_reader(port, baud, par, adr):
    with lock:
        state["mode"] = "РЕАЛЕН МЕТЪР"
        state["info"] = f"{port} · {baud} baud · паритет {par} · адрес {adr}"
    client = ModbusSerialClient(port=port, baudrate=baud, bytesize=8,
                                parity=par, stopbits=1, timeout=1.5)
    client.connect()
    fails = 0
    while True:
        t_start = time.time()
        d, ok = {}, False
        for start, count in BLOCKS:
            try:
                rr = client.read_input_registers(address=start, count=count, slave=adr)
                if rr is None or rr.isError():
                    time.sleep(0.05)
                    continue
                for i in range(0, count - 1, 2):
                    a = start + i
                    if a in KEYMAP:
                        raw = struct.pack(">HH", rr.registers[i], rr.registers[i + 1])
                        v = struct.unpack(">f", raw)[0]
                        if not math.isnan(v):
                            d[KEYMAP[a]] = v
                            ok = True
            except Exception:
                pass
            time.sleep(0.05)
        with lock:
            if ok:
                fails = 0
                state.update(connected=True, ts=time.time(), data=d)
                push_history(d)
            else:
                fails += 1
                if fails >= 3:
                    state["connected"] = False
        if fails >= 15:
            client.close()
            found = find_meter()
            if found:
                port, baud, par, adr = found
                with lock:
                    state["mode"] = "РЕАЛЕН МЕТЪР"
                    state["info"] = f"{port} · {baud} baud · паритет {par} · адрес {adr}"
                client = ModbusSerialClient(port=port, baudrate=baud, bytesize=8,
                                            parity=par, stopbits=1, timeout=1.5)
                client.connect()
            fails = 0
        time.sleep(max(0.2, READ_PERIOD - (time.time() - t_start)))


def reader_boot():
    found = find_meter()
    if found:
        modbus_reader(*found)
    else:
        demo_reader()


# ---------------- СТАТИСТИКА НА ЕНЕРГИЯТА ----------------

def in_day_tariff(hour):
    a, b = settings["day_from"], settings["day_to"]
    return a <= hour < b if a < b else (hour >= a or hour < b)


def energy_tracker():
    """На всеки 30 сек разпределя новата енергия към дневна/нощна тарифа."""
    last_imp = last_exp = None
    while True:
        time.sleep(30)
        with lock:
            if not state["connected"]:
                continue
            imp = state["data"].get("e_imp")
            exp = state["data"].get("e_exp", 0)
        if imp is None:
            continue
        today = date.today().isoformat()
        rec = energy_days.setdefault(today, {"d": 0.0, "n": 0.0, "exp": 0.0})
        if last_imp is not None and imp >= last_imp:
            delta = imp - last_imp
            if delta < 50:   # защита от абсурдни скокове
                key = "d" if in_day_tariff(datetime.now().hour) else "n"
                rec[key] = round(rec[key] + delta, 4)
        if last_exp is not None and exp >= last_exp and exp - last_exp < 50:
            rec["exp"] = round(rec["exp"] + (exp - last_exp), 4)
        last_imp, last_exp = imp, exp
        save_json(DAYS_FILE, energy_days)


def csv_logger():
    new = not os.path.exists(LOG_FILE)
    while True:
        time.sleep(LOG_PERIOD)
        with lock:
            if not state["connected"] or state["mode"] == "ДЕМО":
                continue
            d = dict(state["data"])
        try:
            with open(LOG_FILE, "a", newline="", encoding="utf-8-sig") as f:
                w = csv.writer(f, delimiter=";")
                if new:
                    w.writerow(["време", "U1", "U2", "U3", "U12", "U23", "U31",
                                "I1", "I2", "I3", "I N", "P общо W", "Q общо VAr",
                                "S общо VA", "PF", "Hz", "P demand W",
                                "P demand max W", "THD-U1", "THD-U2", "THD-U3",
                                "THD-I1", "THD-I2", "THD-I3",
                                "E внос kWh", "E износ kWh"])
                    new = False
                w.writerow([time.strftime("%Y-%m-%d %H:%M:%S")] +
                           [f"{d.get(k, 0):.2f}" for k in
                            ("u1", "u2", "u3", "u12", "u23", "u31",
                             "i1", "i2", "i3", "i_n", "ptot", "qtot", "stot",
                             "pftot", "freq", "p_dmd", "p_dmd_max",
                             "thdu1", "thdu2", "thdu3",
                             "thdi1", "thdi2", "thdi3", "e_imp", "e_exp")])
        except Exception:
            pass


# ---------------- API ----------------

@app.route("/api/data")
def api_data():
    with lock:
        return jsonify(connected=state["connected"], ts=state["ts"],
                       mode=state["mode"], info=state["info"], data=state["data"],
                       history=[[round(x, 2) for x in r] for r in history])


@app.route("/api/settings", methods=["GET", "POST"])
def api_settings():
    global settings
    if request.method == "POST":
        try:
            incoming = request.get_json(force=True)
            for k in DEFAULT_SETTINGS:
                if k in incoming:
                    settings[k] = type(DEFAULT_SETTINGS[k])(incoming[k])
            save_json(SETTINGS_FILE, settings)
        except Exception:
            pass
    return jsonify(settings)


@app.route("/api/stats")
def api_stats():
    pd, pn = settings["price_day"], settings["price_night"]
    vat = 1 + settings["vat"] / 100
    days = []
    for k in sorted(energy_days.keys())[-31:]:
        r = energy_days[k]
        cost = (r["d"] * pd + r["n"] * pn) * vat
        days.append({"date": k, "d": round(r["d"], 2), "n": round(r["n"], 2),
                     "exp": round(r.get("exp", 0), 2), "cost": round(cost, 2)})
    month = date.today().strftime("%Y-%m")
    md = mn = mx = 0.0
    for k, r in energy_days.items():
        if k.startswith(month):
            md += r["d"]; mn += r["n"]; mx += r.get("exp", 0)
    mcost = (md * pd + mn * pn) * vat
    return jsonify(days=days, month={"d": round(md, 2), "n": round(mn, 2),
                                     "exp": round(mx, 2), "cost": round(mcost, 2),
                                     "label": month})


@app.route("/api/alarm", methods=["POST"])
def api_alarm():
    try:
        msg = request.get_json(force=True).get("msg", "")[:200]
        new = not os.path.exists(ALARM_FILE)
        with open(ALARM_FILE, "a", newline="", encoding="utf-8-sig") as f:
            w = csv.writer(f, delimiter=";")
            if new:
                w.writerow(["време", "аларма"])
            w.writerow([time.strftime("%Y-%m-%d %H:%M:%S"), msg])
    except Exception:
        pass
    return jsonify(ok=True)


@app.route("/log")
def download_log():
    if os.path.exists(LOG_FILE):
        return send_file(LOG_FILE, as_attachment=True, download_name="sdm630_log.csv")
    return "Още няма записан лог.", 404


@app.route("/alarms")
def download_alarms():
    if os.path.exists(ALARM_FILE):
        return send_file(ALARM_FILE, as_attachment=True, download_name="alarms.csv")
    return "Още няма записани аларми.", 404


# ---------------- ИНТЕРФЕЙС ----------------

PAGE = """<!DOCTYPE html>
<html lang="bg"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>SDM630 Мониторинг</title>
<script src="https://cdnjs.cloudflare.com/ajax/libs/Chart.js/4.4.1/chart.umd.min.js"></script>
<style>
:root{--bg:#10151c;--panel:#1a2230;--line:#2b3648;--tx:#dce6f2;--dim:#7d8ea6;
--l1:#e8c547;--l2:#4caf7d;--l3:#e05252;--acc:#57a8e0;--warn:#e0a030;--alarm:#e05252;--ok:#6fd49a}
*{box-sizing:border-box;margin:0}
body{background:var(--bg);color:var(--tx);font:14px/1.45 'Segoe UI',system-ui,sans-serif;padding:14px}
h1{font-size:17px;font-weight:600;letter-spacing:.06em}
.mono{font-family:Consolas,'Courier New',monospace;font-variant-numeric:tabular-nums}
#top{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px}
#status{padding:3px 12px;border-radius:12px;font-size:12px;background:#3a2020;color:#e08080}
#status.on{background:#1e3a2a;color:var(--ok)}
#status.demo{background:#3a3320;color:#e0c060}
#sub{font-size:11px;color:var(--dim);margin:4px 0 10px}
#toolbar{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
#toolbar a,#toolbar button{background:var(--panel);border:1px solid var(--line);color:var(--tx);
 padding:4px 12px;border-radius:6px;font-size:12px;cursor:pointer;text-decoration:none}
#toolbar a:hover,#toolbar button:hover{border-color:var(--acc)}
#albanner{display:none;background:#4a1e1e;border:1px solid var(--alarm);color:#ffb0b0;
 border-radius:8px;padding:8px 14px;margin-bottom:10px;font-weight:600}
.grid{display:grid;gap:10px;grid-template-columns:repeat(auto-fit,minmax(300px,1fr))}
.card{background:var(--panel);border:1px solid var(--line);border-radius:8px;padding:12px}
.card h2{font-size:11px;text-transform:uppercase;letter-spacing:.12em;color:var(--dim);margin-bottom:8px}
table{width:100%;border-collapse:collapse}
td,th{padding:3px 4px;font-size:14px}
th{font-size:10px;color:var(--dim);text-transform:uppercase;text-align:right;font-weight:500}
td.ph{width:34px;font-weight:700}
.cl1{color:var(--l1)}.cl2{color:var(--l2)}.cl3{color:var(--l3)}
td.val{text-align:right;font-size:15px}
.warn{color:var(--warn)!important}.alarm{color:var(--alarm)!important;font-weight:700}
.big{display:flex;gap:16px;flex-wrap:wrap}
.big>div{flex:1;min-width:100px}
.big .lbl{font-size:11px;color:var(--dim);text-transform:uppercase;letter-spacing:.1em}
.big .num{font-size:24px;font-weight:600}
.big .sm{font-size:16px;font-weight:600}
.big .lv{color:var(--ok)}
#bal{height:14px;border-radius:7px;overflow:hidden;display:flex;margin-top:6px;background:var(--line)}
#bal div{height:100%;transition:width .5s}
#b1{background:var(--l1)}#b2{background:var(--l2)}#b3{background:var(--l3)}
canvas{width:100%!important}
.chartbox{height:200px}
#settings{display:none}
#settings label{display:block;font-size:11px;color:var(--dim);margin-top:8px}
#settings input{width:100%;background:var(--bg);border:1px solid var(--line);color:var(--tx);
 border-radius:5px;padding:5px 8px;font-size:13px}
#settings .row{display:grid;grid-template-columns:1fr 1fr;gap:8px}
#savebtn{margin-top:12px;width:100%;background:#1e3a2a;border:1px solid var(--ok);color:var(--ok);
 padding:7px;border-radius:6px;cursor:pointer;font-size:13px}
#stat_tbl td{font-size:12px;padding:2px 4px}
#stat_tbl td:first-child{color:var(--dim)}
#foot{margin-top:10px;font-size:11px;color:var(--dim)}
</style></head><body>
<div id="top">
  <h1>⚡ SDM630 · МОНИТОРИНГ НА МРЕЖОВИ ПАРАМЕТРИ</h1>
  <div id="toolbar">
    <button onclick="askNotif()" id="notifBtn">🔔 Известия</button>
    <button onclick="toggleSettings()">⚙ Настройки</button>
    <button id="pauseBtn" onclick="paused=!paused;this.textContent=paused?'▶ Продължи':'⏸ Пауза'">⏸ Пауза</button>
    <a href="/log">⬇ CSV</a>
    <a href="/alarms">⬇ Аларми</a>
    <span id="status">свързване…</span>
  </div>
</div>
<div id="sub"></div>
<div id="albanner"></div>
<div class="grid">
  <div class="card"><h2>Обща мощност</h2>
    <div class="big">
      <div><div class="lbl">P активна</div><div class="num mono" id="ptot">–</div></div>
      <div><div class="lbl">Q реактивна</div><div class="num mono" id="qtot">–</div></div>
      <div><div class="lbl">S пълна</div><div class="num mono" id="stot">–</div></div>
      <div><div class="lbl">cos φ</div><div class="num mono" id="pftot">–</div></div>
      <div><div class="lbl">Честота</div><div class="num mono" id="freq">–</div></div>
    </div>
    <h2 style="margin-top:10px">Разпределение на товара по фази</h2>
    <div id="bal"><div id="b1" style="width:33%"></div><div id="b2" style="width:33%"></div><div id="b3" style="width:34%"></div></div>
  </div>
  <div class="card"><h2>Енергия · Разход в лв</h2>
    <div class="big">
      <div><div class="lbl">Днес</div><div class="sm mono" id="today_kwh">–</div></div>
      <div><div class="lbl">Днес · лв</div><div class="sm mono lv" id="today_lv">–</div></div>
      <div><div class="lbl" id="month_lbl">Месец</div><div class="sm mono" id="month_kwh">–</div></div>
      <div><div class="lbl">Месец · лв</div><div class="sm mono lv" id="month_lv">–</div></div>
    </div>
    <div class="big" style="margin-top:10px">
      <div><div class="lbl">Брояч внос</div><div class="sm mono" id="eimp">–</div></div>
      <div><div class="lbl">Брояч износ</div><div class="sm mono" id="eexp">–</div></div>
      <div><div class="lbl">P demand макс</div><div class="sm mono" id="pdmdmax">–</div></div>
    </div></div>
  <div class="card" id="settings"><h2>⚙ Настройки</h2>
    <div class="row">
      <div><label>Дневна цена лв/kWh</label><input id="s_price_day" type="number" step="0.001"></div>
      <div><label>Нощна цена лв/kWh</label><input id="s_price_night" type="number" step="0.001"></div>
      <div><label>Дневна от (час)</label><input id="s_day_from" type="number" min="0" max="23"></div>
      <div><label>Дневна до (час)</label><input id="s_day_to" type="number" min="0" max="23"></div>
      <div><label>ДДС %</label><input id="s_vat" type="number"></div>
      <div><label>Праг P, W</label><input id="s_al_pmax" type="number"></div>
      <div><label>U мин, V</label><input id="s_al_umin" type="number"></div>
      <div><label>U макс, V</label><input id="s_al_umax" type="number"></div>
      <div><label>cos φ мин</label><input id="s_al_pfmin" type="number" step="0.01"></div>
      <div><label>THD-I макс %</label><input id="s_al_thdimax" type="number"></div>
    </div>
    <button id="savebtn" onclick="saveSettings()">Запази настройките</button>
  </div>
  <div class="card"><h2>Междуфазни напрежения · Demand</h2>
    <div class="big">
      <div><div class="lbl">L1-L2</div><div class="num mono" id="u12">–</div></div>
      <div><div class="lbl">L2-L3</div><div class="num mono" id="u23">–</div></div>
      <div><div class="lbl">L3-L1</div><div class="num mono" id="u31">–</div></div>
    </div>
    <div class="big" style="margin-top:10px">
      <div><div class="lbl">P demand</div><div class="sm mono" id="pdmd">–</div></div>
      <div><div class="lbl">I неутрала</div><div class="sm mono" id="in_">–</div></div>
    </div></div>
</div>
<div class="grid" style="margin-top:10px">
  <div class="card" style="grid-column:1/-1"><h2>Фазни величини</h2>
    <table class="mono">
      <tr><th></th><th>U · V</th><th>I · A</th><th>P · W</th><th>Q · VAr</th><th>S · VA</th><th>PF</th><th>THD-U %</th><th>THD-I %</th></tr>
      <tr><td class="ph cl1">L1</td><td class="val" id="u1">–</td><td class="val" id="i1">–</td><td class="val" id="p1">–</td><td class="val" id="q1">–</td><td class="val" id="s1">–</td><td class="val" id="pf1">–</td><td class="val" id="thdu1">–</td><td class="val" id="thdi1">–</td></tr>
      <tr><td class="ph cl2">L2</td><td class="val" id="u2">–</td><td class="val" id="i2">–</td><td class="val" id="p2">–</td><td class="val" id="q2">–</td><td class="val" id="s2">–</td><td class="val" id="pf2">–</td><td class="val" id="thdu2">–</td><td class="val" id="thdi2">–</td></tr>
      <tr><td class="ph cl3">L3</td><td class="val" id="u3">–</td><td class="val" id="i3">–</td><td class="val" id="p3">–</td><td class="val" id="q3">–</td><td class="val" id="s3">–</td><td class="val" id="pf3">–</td><td class="val" id="thdu3">–</td><td class="val" id="thdi3">–</td></tr>
    </table>
  </div>
</div>
<div class="grid" style="margin-top:10px">
  <div class="card"><h2>Активна мощност · W</h2><div class="chartbox"><canvas id="chP"></canvas></div></div>
  <div class="card"><h2>Напрежения по фази · V</h2><div class="chartbox"><canvas id="chU"></canvas></div></div>
  <div class="card"><h2>Токове по фази · A</h2><div class="chartbox"><canvas id="chI"></canvas></div></div>
  <div class="card"><h2>Дневна консумация · kWh (30 дни)</h2><div class="chartbox"><canvas id="chD"></canvas></div></div>
</div>
<div class="grid" style="margin-top:10px">
  <div class="card"><h2>Последни дни</h2>
    <table id="stat_tbl" class="mono"><tr><th style="text-align:left">дата</th><th>ден kWh</th><th>нощ kWh</th><th>износ</th><th>лв с ДДС</th></tr></table>
  </div>
</div>
<div id="foot">Опресняване на 2 s · Жълто ±5% / Червено ±10% от 230 V · Цени и прагове: бутон ⚙ Настройки</div>
<script>
const $=id=>document.getElementById(id);
const css=v=>getComputedStyle(document.documentElement).getPropertyValue(v).trim();
Chart.defaults.color=css('--dim');Chart.defaults.borderColor=css('--line');
Chart.defaults.font.family="Consolas,monospace";Chart.defaults.font.size=11;
let paused=false,cfg=null,lastAlarm={};
const SKEYS=['price_day','price_night','day_from','day_to','vat','al_pmax','al_umin','al_umax','al_pfmin','al_thdimax'];
const mk=(el,ds,type,extra)=>new Chart($(el),{type:type||'line',
 data:{labels:[],datasets:ds.map(d=>({...d,tension:.25,pointRadius:0,borderWidth:1.6}))},
 options:{animation:false,maintainAspectRatio:false,interaction:{mode:'index',intersect:false},
  plugins:{legend:{display:ds.length>1,labels:{boxWidth:10}}},
  scales:Object.assign({x:{ticks:{maxTicksLimit:8},stacked:type==='bar'},
   y:{grace:'5%',stacked:type==='bar'}},extra||{})}});
const chP=mk('chP',[{label:'P',borderColor:css('--acc'),fill:{target:'origin'},backgroundColor:'rgba(87,168,224,.12)'}]);
const chU=mk('chU',[{label:'L1',borderColor:css('--l1')},{label:'L2',borderColor:css('--l2')},{label:'L3',borderColor:css('--l3')}]);
const chI=mk('chI',[{label:'L1',borderColor:css('--l1')},{label:'L2',borderColor:css('--l2')},{label:'L3',borderColor:css('--l3')}]);
const chD=mk('chD',[{label:'ден',backgroundColor:css('--l1')},{label:'нощ',backgroundColor:'#3a5a8a'}],'bar');
const f=(v,d=1)=>v==null?'–':v.toLocaleString('bg-BG',{minimumFractionDigits:d,maximumFractionDigits:d});
function ucls(el,v){el.className='val';if(v==null||!cfg)return;
 if(v<cfg.al_umin||v>cfg.al_umax)el.classList.add('alarm');
 else if(v<218.5||v>241.5)el.classList.add('warn');}
function toggleSettings(){const s=$('settings');s.style.display=s.style.display==='block'?'none':'block';}
function askNotif(){if('Notification'in window)Notification.requestPermission().then(p=>{
 $('notifBtn').textContent=p==='granted'?'🔔 Разрешени':'🔕 Забранени';});}
async function loadSettings(){cfg=await(await fetch('/api/settings')).json();
 for(const k of SKEYS)$('s_'+k).value=cfg[k];}
async function saveSettings(){const o={};for(const k of SKEYS)o[k]=parseFloat($('s_'+k).value);
 cfg=await(await fetch('/api/settings',{method:'POST',headers:{'Content-Type':'application/json'},
  body:JSON.stringify(o)})).json();refreshStats();$('settings').style.display='none';}
function beep(){try{const a=new (window.AudioContext||window.webkitAudioContext)();
 const o=a.createOscillator(),g=a.createGain();o.connect(g);g.connect(a.destination);
 o.frequency.value=880;g.gain.value=.15;o.start();o.stop(a.currentTime+.4);}catch(e){}}
function fireAlarm(key,msg){const now=Date.now();
 if(lastAlarm[key]&&now-lastAlarm[key]<120000)return;
 lastAlarm[key]=now;
 const b=$('albanner');b.textContent='⚠ '+msg;b.style.display='block';
 setTimeout(()=>{b.style.display='none';},60000);
 beep();
 if('Notification'in window&&Notification.permission==='granted')
  new Notification('SDM630 Аларма',{body:msg});
 fetch('/api/alarm',{method:'POST',headers:{'Content-Type':'application/json'},
  body:JSON.stringify({msg:msg})});}
function checkAlarms(d){if(!cfg||!cfg.al_on)return;
 if(d.ptot!=null&&d.ptot>cfg.al_pmax)fireAlarm('p','Мощност '+f(d.ptot,0)+' W > праг '+cfg.al_pmax+' W');
 for(const ph of[1,2,3]){const u=d['u'+ph];
  if(u!=null&&u>1&&(u<cfg.al_umin||u>cfg.al_umax))
   fireAlarm('u'+ph,'Напрежение L'+ph+' = '+f(u)+' V извън '+cfg.al_umin+'-'+cfg.al_umax+' V');
  const t=d['thdi'+ph];
  if(t!=null&&d['i'+ph]>0.5&&t>cfg.al_thdimax)
   fireAlarm('t'+ph,'THD-I L'+ph+' = '+f(t)+'% > '+cfg.al_thdimax+'%');}
 if(d.pftot!=null&&d.ptot>200&&Math.abs(d.pftot)<cfg.al_pfmin)
  fireAlarm('pf','cos φ = '+f(d.pftot,2)+' < '+cfg.al_pfmin);}
async function refreshStats(){
 try{const s=await(await fetch('/api/stats')).json();
  const days=s.days||[];const today=days.length?days[days.length-1]:null;
  if(today){$('today_kwh').textContent=f(today.d+today.n,1)+' kWh';
   $('today_lv').textContent=f(today.cost,2)+' лв';}
  $('month_lbl').textContent='Месец '+(s.month.label||'');
  $('month_kwh').textContent=f(s.month.d+s.month.n,0)+' kWh';
  $('month_lv').textContent=f(s.month.cost,2)+' лв';
  chD.data.labels=days.map(x=>x.date.slice(8)+'.'+x.date.slice(5,7));
  chD.data.datasets[0].data=days.map(x=>x.d);
  chD.data.datasets[1].data=days.map(x=>x.n);chD.update();
  const t=$('stat_tbl');
  while(t.rows.length>1)t.deleteRow(1);
  for(const x of days.slice(-10).reverse()){const r=t.insertRow();
   r.innerHTML='<td>'+x.date+'</td><td class="val">'+f(x.d,1)+'</td><td class="val">'+f(x.n,1)+
    '</td><td class="val">'+f(x.exp,1)+'</td><td class="val" style="color:var(--ok)">'+f(x.cost,2)+'</td>';}
 }catch(e){}}
async function tick(){
 try{
  const r=await fetch('/api/data');const j=await r.json();
  const st=$('status');
  if(j.mode==='ДЕМО'){st.textContent='ДЕМО РЕЖИМ';st.className='demo';}
  else if(j.connected){st.textContent='СВЪРЗАН';st.className='on';}
  else{st.textContent=j.mode==='търсене...'?'ТЪРСЕНЕ НА МЕТЪР…':'НЯМА ВРЪЗКА';st.className='';}
  $('sub').textContent=j.info||'';
  const d=j.data||{};
  $('ptot').textContent=f(d.ptot,0)+' W';$('qtot').textContent=f(d.qtot,0)+' VAr';
  $('stot').textContent=f(d.stot,0)+' VA';$('freq').textContent=f(d.freq,2)+' Hz';
  $('pftot').textContent=f(d.pftot,3);
  $('pftot').className='num mono'+((d.pftot!=null&&Math.abs(d.pftot)<0.9)?' warn':'');
  $('eimp').textContent=f(d.e_imp,2)+' kWh';$('eexp').textContent=f(d.e_exp,2)+' kWh';
  $('pdmd').textContent=f(d.p_dmd,0)+' W';$('pdmdmax').textContent=f(d.p_dmd_max,0)+' W';
  $('in_').textContent=f(d.i_n,2)+' A';
  for(const k of['u12','u23','u31'])$(k).textContent=f(d[k]);
  for(const ph of[1,2,3]){
   $('u'+ph).textContent=f(d['u'+ph]);ucls($('u'+ph),d['u'+ph]);
   $('i'+ph).textContent=f(d['i'+ph],2);$('p'+ph).textContent=f(d['p'+ph],0);
   $('q'+ph).textContent=f(d['q'+ph],0);$('s'+ph).textContent=f(d['s'+ph],0);
   $('pf'+ph).textContent=f(d['pf'+ph],2);
   $('thdu'+ph).textContent=f(d['thdu'+ph]);$('thdi'+ph).textContent=f(d['thdi'+ph]);}
  const itot=(d.i1||0)+(d.i2||0)+(d.i3||0);
  if(itot>0.05){$('b1').style.width=(d.i1/itot*100)+'%';
   $('b2').style.width=(d.i2/itot*100)+'%';$('b3').style.width=(d.i3/itot*100)+'%';}
  checkAlarms(d);
  if(!paused){
   const h=j.history||[];
   const lab=h.map(r=>new Date(r[0]*1000).toLocaleTimeString('bg-BG'));
   chP.data.labels=lab;chP.data.datasets[0].data=h.map(r=>r[1]);chP.update();
   chU.data.labels=lab;[0,1,2].forEach(k=>chU.data.datasets[k].data=h.map(r=>r[2+k]));chU.update();
   chI.data.labels=lab;[0,1,2].forEach(k=>chI.data.datasets[k].data=h.map(r=>r[5+k]));chI.update();
  }
 }catch(e){}
}
loadSettings();refreshStats();
setInterval(tick,2000);tick();
setInterval(refreshStats,60000);
</script></body></html>"""


@app.route("/")
def index():
    return Response(PAGE, mimetype="text/html")


if __name__ == "__main__":
    threading.Thread(target=reader_boot, daemon=True).start()
    threading.Thread(target=csv_logger, daemon=True).start()
    threading.Thread(target=energy_tracker, daemon=True).start()
    threading.Timer(1.5, lambda: webbrowser.open(f"http://localhost:{WEB_PORT}")).start()
    print("\n  SDM630 МОНИТОР v3 е стартиран.")
    print(f"  Табло: http://localhost:{WEB_PORT}")
    print("  Този прозорец трябва да остане отворен. Затвори го за спиране.\n")
    app.run(host="0.0.0.0", port=WEB_PORT, debug=False)
