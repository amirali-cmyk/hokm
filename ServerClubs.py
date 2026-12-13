#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Hokm Pro v8 — سرویس مستقل باشگاه‌ها."""
import os, re, time, sqlite3, secrets, logging, hmac, hashlib, json
from pathlib import Path
from functools import wraps
from flask import Flask, request, jsonify, g
from flask_cors import CORS
from flask_socketio import SocketIO, emit, join_room, leave_room

BASE = Path(__file__).resolve().parent
DATA_DIR = Path(os.environ.get("DATA_DIR", str(BASE)))
DATA_DIR.mkdir(parents=True, exist_ok=True)
DB_PATH = Path(os.environ.get("CLUBS_DB_PATH", str(DATA_DIR / "hokm_clubs.db")))
USERS_DB = Path(os.environ.get("HOKM_USERS_DB", str(DATA_DIR / "hokm_friends.db")))
ORIGINS = [x.strip() for x in os.environ.get("CORS_ORIGINS", "https://amirali-cmyk.github.io,http://localhost:3000,http://localhost:8080").split(",") if x.strip()]
app = Flask(__name__)
app.config["SECRET_KEY"] = os.environ.get("HOKM_SECRET", secrets.token_hex(32))
CORS(app, resources={r"/api/*": {"origins": ORIGINS}}, supports_credentials=False)
socketio = SocketIO(app, cors_allowed_origins=ORIGINS, async_mode="threading", ping_interval=25, ping_timeout=60)
logging.basicConfig(level=os.environ.get("LOG_LEVEL", "INFO"))
log = logging.getLogger("hokm.clubs")
ROLES = {"leader": 4, "officer": 3, "elder": 2, "member": 1}
ROLE_FA = {"leader":"رهبر", "officer":"افسر", "elder":"عضو ارشد", "member":"عضو"}
MAX_MEMBERS = 50
CHAT_LIMIT = 500
_rate = {}

def db():
    if "db" not in g:
        conn=sqlite3.connect(str(DB_PATH), timeout=15)
        conn.row_factory=sqlite3.Row
        conn.execute("PRAGMA foreign_keys=ON")
        g.db=conn
    return g.db

@app.teardown_appcontext
def close_db(exc=None):
    conn=g.pop("db",None)
    if conn: conn.close()

def init_db():
    conn=sqlite3.connect(str(DB_PATH))
    conn.execute("PRAGMA journal_mode=WAL")
    conn.executescript("""
    CREATE TABLE IF NOT EXISTS clans(
      id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL COLLATE NOCASE UNIQUE,
      description TEXT NOT NULL DEFAULT '', logo TEXT NOT NULL DEFAULT 'lion',
      is_public INTEGER NOT NULL DEFAULT 1, owner_id TEXT NOT NULL,
      created_at INTEGER NOT NULL, trophy INTEGER NOT NULL DEFAULT 0,
      wins INTEGER NOT NULL DEFAULT 0, losses INTEGER NOT NULL DEFAULT 0,
      war_wins INTEGER NOT NULL DEFAULT 0, war_losses INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS clan_members(
      id INTEGER PRIMARY KEY AUTOINCREMENT, clan_id INTEGER NOT NULL REFERENCES clans(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL, display_name TEXT NOT NULL, avatar TEXT NOT NULL DEFAULT '👤',
      role TEXT NOT NULL DEFAULT 'member', joined_at INTEGER NOT NULL,
      trophies INTEGER NOT NULL DEFAULT 0, UNIQUE(clan_id,user_id)
    );
    CREATE INDEX IF NOT EXISTS idx_members_user ON clan_members(user_id);
    CREATE INDEX IF NOT EXISTS idx_members_clan ON clan_members(clan_id);
    CREATE TABLE IF NOT EXISTS clan_chat(
      id INTEGER PRIMARY KEY AUTOINCREMENT, clan_id INTEGER NOT NULL REFERENCES clans(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL, display_name TEXT NOT NULL, avatar TEXT NOT NULL DEFAULT '👤',
      message TEXT NOT NULL, created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_chat_clan ON clan_chat(clan_id,id);
    CREATE TABLE IF NOT EXISTS clan_requests(
      id INTEGER PRIMARY KEY AUTOINCREMENT, clan_id INTEGER NOT NULL REFERENCES clans(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL, display_name TEXT NOT NULL, avatar TEXT NOT NULL DEFAULT '👤',
      message TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'pending',
      created_at INTEGER NOT NULL, UNIQUE(clan_id,user_id)
    );
    CREATE TABLE IF NOT EXISTS clan_wars(
      id INTEGER PRIMARY KEY AUTOINCREMENT, week_key TEXT NOT NULL, clan_a INTEGER NOT NULL REFERENCES clans(id) ON DELETE CASCADE,
      clan_b INTEGER NOT NULL REFERENCES clans(id) ON DELETE CASCADE, score_a INTEGER NOT NULL DEFAULT 0,
      score_b INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'scheduled',
      created_at INTEGER NOT NULL, game_id TEXT UNIQUE,
      round_no INTEGER NOT NULL DEFAULT 1, slot_no INTEGER NOT NULL DEFAULT 0,
      winner_clan_id INTEGER REFERENCES clans(id),
      UNIQUE(week_key,clan_a,clan_b,round_no)
    );
    """)
    # مهاجرت دیتابیس‌های نسخه‌های قبلی
    war_cols={row[1] for row in conn.execute("PRAGMA table_info(clan_wars)")}
    if "game_id" not in war_cols:
        conn.execute("ALTER TABLE clan_wars ADD COLUMN game_id TEXT")
    if "round_no" not in war_cols:
        conn.execute("ALTER TABLE clan_wars ADD COLUMN round_no INTEGER NOT NULL DEFAULT 1")
    if "slot_no" not in war_cols:
        conn.execute("ALTER TABLE clan_wars ADD COLUMN slot_no INTEGER NOT NULL DEFAULT 0")
    if "winner_clan_id" not in war_cols:
        conn.execute("ALTER TABLE clan_wars ADD COLUMN winner_clan_id INTEGER")
    conn.execute("CREATE UNIQUE INDEX IF NOT EXISTS idx_clan_wars_game ON clan_wars(game_id) WHERE game_id IS NOT NULL")
    # Enforce one-club-per-user at the database layer, not only in application checks.
    duplicates=conn.execute("SELECT user_id FROM clan_members GROUP BY user_id HAVING COUNT(*)>1 LIMIT 1").fetchone()
    if not duplicates:
        conn.execute("CREATE UNIQUE INDEX IF NOT EXISTS idx_one_clan_per_user ON clan_members(user_id)")
    else:
        log.error("Legacy duplicate club memberships found; unique membership index was not created")
    conn.commit(); conn.close()

def now(): return int(time.time()*1000)
def clean(value, limit, fallback=""):
    value=str(value or "").strip()
    value=re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", "", value)
    return value[:limit] or fallback
def json_error(message,status=400): return jsonify({"ok":False,"error":message}),status

def verify_user(token):
    """اعتبارسنجی توکن با دیتابیس کاربران سرویس Friends؛ توکن مهمان پذیرفته نیست."""
    if not token or not USERS_DB.exists(): return None
    try:
        conn=sqlite3.connect(str(USERS_DB), timeout=4)
        row=conn.execute("SELECT user_id,name,avatar FROM users WHERE user_id=?", (token,)).fetchone()
        conn.close()
        if row: return {"user_id":row[0],"name":row[1],"avatar":row[2] or "👤"}
    except sqlite3.Error as exc:
        log.warning("Auth database unavailable: %s", exc)
    return None

def auth_required(fn):
    @wraps(fn)
    def wrapped(*args,**kwargs):
        token=request.headers.get("Authorization","").removeprefix("Bearer ").strip()
        user=verify_user(token)
        if not user: return json_error("برای استفاده از باشگاه‌ها وارد حساب کاربری شوید.",401)
        g.user=user
        return fn(*args,**kwargs)
    return wrapped

def member(clan_id,user_id=None):
    return db().execute("SELECT * FROM clan_members WHERE clan_id=? AND user_id=?", (clan_id,user_id or g.user["user_id"])).fetchone()
def clan_or_404(clan_id):
    c=db().execute("SELECT * FROM clans WHERE id=?", (clan_id,)).fetchone()
    return c
def require_member(clan_id):
    m=member(clan_id)
    if not m: return None
    return m
def require_role(clan_id, minimum):
    m=require_member(clan_id)
    if not m or ROLES.get(m["role"],0)<ROLES[minimum]: return None
    return m
def clan_payload(c):
    count=db().execute("SELECT COUNT(*) FROM clan_members WHERE clan_id=?", (c["id"],)).fetchone()[0]
    return {"id":c["id"],"name":c["name"],"description":c["description"],"logo":c["logo"],
      "isPublic":bool(c["is_public"]),"ownerId":c["owner_id"],"createdAt":c["created_at"],
      "trophies":c["trophy"],"wins":c["wins"],"losses":c["losses"],"warWins":c["war_wins"],
      "warLosses":c["war_losses"],"members":count,"capacity":MAX_MEMBERS}
def my_clan_id(user_id):
    r=db().execute("SELECT clan_id FROM clan_members WHERE user_id=?", (user_id,)).fetchone()
    return r["clan_id"] if r else None

@app.get("/health")
def health(): return jsonify({"ok":True,"service":"hokm-clubs","version":"8.2.0"})

@app.get("/api/clans")
def list_clans():
    q=clean(request.args.get("q"),40)
    sort=request.args.get("sort","trophies")
    order={"trophies":"c.trophy DESC","members":"members DESC","newest":"c.created_at DESC","name":"c.name COLLATE NOCASE ASC"}.get(sort,"c.trophy DESC")
    sql="""SELECT c.*,COUNT(m.id) AS members FROM clans c LEFT JOIN clan_members m ON m.clan_id=c.id
           WHERE c.is_public=1 AND (?='' OR c.name LIKE ? OR c.description LIKE ?)
           GROUP BY c.id ORDER BY """+order+" LIMIT 50"
    rows=db().execute(sql,(q,f"%{q}%",f"%{q}%")).fetchall()
    return jsonify({"ok":True,"clans":[{**clan_payload(r),"members":r["members"]} for r in rows]})

@app.post("/api/clans")
@auth_required
def create_clan():
    data=request.get_json(silent=True) or {}
    name=clean(data.get("name"),24)
    desc=clean(data.get("description"),180)
    logo=clean(data.get("logo"),20,"lion")
    if len(name)<3: return json_error("نام باشگاه باید حداقل ۳ کاراکتر باشد.")
    if not re.fullmatch(r"[\w\u0600-\u06FF .-]{3,24}",name,re.UNICODE): return json_error("نام باشگاه شامل نویسه نامعتبر است.")
    if logo not in {"lion","eagle","wolf","dragon","phoenix","tiger","bear","shark","panther","cobra","hawk","bull"}: return json_error("لوگوی انتخابی معتبر نیست.")
    if my_clan_id(g.user["user_id"]): return json_error("هر بازیکن فقط می‌تواند عضو یک باشگاه باشد.",409)
    # هزینه از کیف پول سمت سرور کسر می‌شود؛ اگر جدول پروفایل موجود نباشد، ساخت رایگان غیرفعال است.
    coin_col=None
    try:
        conn=sqlite3.connect(str(USERS_DB),timeout=5); conn.row_factory=sqlite3.Row
        cols=[x[1] for x in conn.execute("PRAGMA table_info(users)").fetchall()]
        coin_col=next((x for x in ("coins","coin","balance") if x in cols),None)
        if coin_col:
            row=conn.execute(f"SELECT {coin_col} AS coins FROM users WHERE user_id=?", (g.user["user_id"],)).fetchone()
            if row is None or int(row["coins"] or 0)<500: conn.close(); return json_error("برای ساخت باشگاه به ۵۰۰ سکه نیاز دارید.",402)
            conn.execute(f"UPDATE users SET {coin_col}={coin_col}-500 WHERE user_id=?", (g.user["user_id"],)); conn.commit()
            coin_balance = conn.execute(f"SELECT {coin_col} FROM users WHERE user_id=?", (g.user["user_id"],)).fetchone()[0]
        else:
            conn.close(); return json_error("کیف پول سرور در دیتابیس حساب کاربری موجود نیست؛ برای جلوگیری از ساخت رایگان، عملیات متوقف شد.",503)
        conn.close()
    except sqlite3.Error:
        return json_error("امکان بررسی موجودی سکه وجود ندارد.",503)
    conn=db()
    try:
        cur=conn.execute("INSERT INTO clans(name,description,logo,is_public,owner_id,created_at) VALUES(?,?,?,?,?,?)",
          (name,desc,logo,1 if data.get("isPublic",True) else 0,g.user["user_id"],now()))
        cid=cur.lastrowid
        conn.execute("INSERT INTO clan_members(clan_id,user_id,display_name,avatar,role,joined_at) VALUES(?,?,?,?,?,?)",
          (cid,g.user["user_id"],g.user["name"],g.user["avatar"],"leader",now()))
        conn.commit()
    except sqlite3.IntegrityError:
        conn.rollback()
        # اگر درج باشگاه به‌دلیل نام تکراری یا عضویت همزمان شکست خورد، هزینه برگردد.
        try:
            refund=sqlite3.connect(str(USERS_DB),timeout=5)
            refund_col=coin_col if coin_col in ("coins","coin","balance") else "coins"
            refund.execute(f"UPDATE users SET {refund_col}={refund_col}+500 WHERE user_id=?", (g.user["user_id"],))
            refund.commit(); refund.close()
        except sqlite3.Error:
            log.exception("Coin refund failed for user %s", g.user["user_id"])
        return json_error("نام باشگاه تکراری است یا عضویت شما همزمان تغییر کرده؛ هزینه به کیف پول بازگردانده شد.",409)
    except Exception:
        conn.rollback()
        try:
            refund=sqlite3.connect(str(USERS_DB),timeout=5)
            refund.execute(f"UPDATE users SET {coin_col}={coin_col}+500 WHERE user_id=?", (g.user["user_id"],))
            refund.commit(); refund.close()
        except sqlite3.Error:
            log.exception("Coin refund failed after unexpected create error for user %s",g.user["user_id"])
        log.exception("Club creation failed")
        return json_error("ساخت باشگاه انجام نشد؛ اگر هزینه کسر شده باشد به کیف پول برگردانده می‌شود.",500)
    return jsonify({"ok":True,"clan":clan_payload(clan_or_404(cid)),"walletCoins":coin_balance}),201

@app.get("/api/clans/<int:cid>")
def get_clan(cid):
    c=clan_or_404(cid)
    if not c: return json_error("باشگاه پیدا نشد.",404)
    if not c["is_public"]:
        token=request.headers.get("Authorization","").removeprefix("Bearer ").strip()
        user=verify_user(token)
        if not user or not member(cid,user["user_id"]): return json_error("این باشگاه خصوصی است.",403)
    return jsonify({"ok":True,"clan":clan_payload(c)})

@app.delete("/api/clans/<int:cid>")
@auth_required
def delete_clan(cid):
    if not require_role(cid,"leader"): return json_error("فقط رهبر می‌تواند باشگاه را حذف کند.",403)
    db().execute("DELETE FROM clans WHERE id=?",(cid,)); db().commit()
    return jsonify({"ok":True})

@app.post("/api/clans/<int:cid>/join")
@auth_required
def join_clan(cid):
    c=clan_or_404(cid)
    if not c: return json_error("باشگاه پیدا نشد.",404)
    uid=g.user["user_id"]
    if my_clan_id(uid): return json_error("ابتدا باید از باشگاه فعلی خارج شوید.",409)
    count=db().execute("SELECT COUNT(*) FROM clan_members WHERE clan_id=?",(cid,)).fetchone()[0]
    if count>=MAX_MEMBERS: return json_error("ظرفیت باشگاه تکمیل است.",409)
    data=request.get_json(silent=True) or {}
    if c["is_public"]:
        try:
            db().execute("INSERT INTO clan_members(clan_id,user_id,display_name,avatar,role,joined_at) VALUES(?,?,?,?,?,?)",
              (cid,uid,g.user["name"],g.user["avatar"],"member",now())); db().commit()
        except sqlite3.IntegrityError:
            db().rollback(); return json_error("شما هم‌اکنون عضو یک باشگاه هستید.",409)
        socketio.emit("clan:member_joined",{"userId":uid,"name":g.user["name"]},room=f"clan:{cid}")
        return jsonify({"ok":True,"joined":True})
    try:
        existing=db().execute("SELECT id,status FROM clan_requests WHERE clan_id=? AND user_id=?",(cid,uid)).fetchone()
        if existing and existing["status"]!="pending":
            db().execute("UPDATE clan_requests SET status='pending',message=?,created_at=? WHERE id=?",(clean(data.get("message"),180),now(),existing["id"]))
        elif existing:
            return json_error("درخواست قبلی شما هنوز در انتظار بررسی است.",409)
        else:
            db().execute("INSERT INTO clan_requests(clan_id,user_id,display_name,avatar,message,created_at) VALUES(?,?,?,?,?,?)",
              (cid,uid,g.user["name"],g.user["avatar"],clean(data.get("message"),180),now()))
        db().commit()
    except sqlite3.IntegrityError:
        db().rollback(); return json_error("درخواست عضویت قابل ثبت نیست.",409)
    socketio.emit("clan:request",{"userId":uid,"name":g.user["name"]},room=f"clan:{cid}")
    return jsonify({"ok":True,"requested":True})

@app.post("/api/clans/<int:cid>/leave")
@auth_required
def leave_clan(cid):
    m=require_member(cid)
    if not m: return json_error("عضو این باشگاه نیستید.",403)
    if m["role"]=="leader":
        count=db().execute("SELECT COUNT(*) FROM clan_members WHERE clan_id=?",(cid,)).fetchone()[0]
        if count>1: return json_error("ابتدا رهبری را منتقل کنید یا اعضا را خارج کنید.",409)
        db().execute("DELETE FROM clans WHERE id=?",(cid,))
    else: db().execute("DELETE FROM clan_members WHERE clan_id=? AND user_id=?",(cid,g.user["user_id"]))
    db().commit(); socketio.emit("clan:member_left",{"userId":g.user["user_id"]},room=f"clan:{cid}")
    return jsonify({"ok":True})

@app.post("/api/clans/<int:cid>/kick")
@auth_required
def kick_member(cid):
    actor=require_role(cid,"officer")
    data=request.get_json(silent=True) or {}; target=clean(data.get("userId"),100)
    victim=member(cid,target)
    if not actor or not victim: return json_error("دسترسی یا عضو هدف معتبر نیست.",403)
    if victim["role"]=="leader" or ROLES[victim["role"]]>=ROLES[actor["role"]]: return json_error("نمی‌توانید این عضو را اخراج کنید.",403)
    db().execute("DELETE FROM clan_members WHERE clan_id=? AND user_id=?",(cid,target)); db().commit()
    socketio.emit("clan:member_kicked",{"userId":target},room=f"clan:{cid}")
    return jsonify({"ok":True})

@app.post("/api/clans/<int:cid>/promote")
@auth_required
def promote_member(cid):
    actor=require_role(cid,"officer")
    data=request.get_json(silent=True) or {}; target=clean(data.get("userId"),100)
    role=data.get("role")
    victim=member(cid,target)
    if not actor or not victim: return json_error("دسترسی یا عضو هدف معتبر نیست.",403)
    if role not in ("officer","elder","member") or victim["role"]=="leader": return json_error("نقش انتخابی معتبر نیست.",400)
    if actor["role"]!="leader" and (role=="officer" or ROLES[victim["role"]]>=ROLES[actor["role"]]): return json_error("افسر فقط می‌تواند اعضای پایین‌تر را مدیریت کند.",403)
    db().execute("UPDATE clan_members SET role=? WHERE clan_id=? AND user_id=?",(role,cid,target)); db().commit()
    socketio.emit("clan:role_changed",{"userId":target,"role":role,"roleFa":ROLE_FA[role]},room=f"clan:{cid}")
    return jsonify({"ok":True})

@app.get("/api/clans/<int:cid>/members")
def list_members(cid):
    c=clan_or_404(cid)
    if not c: return json_error("باشگاه پیدا نشد.",404)
    if not c["is_public"]:
        token=request.headers.get("Authorization","").removeprefix("Bearer ").strip()
        user=verify_user(token)
        if not user or not member(cid,user["user_id"]): return json_error("این باشگاه خصوصی است.",403)
    rows=db().execute("SELECT user_id,display_name,avatar,role,joined_at,trophies FROM clan_members WHERE clan_id=? ORDER BY CASE role WHEN 'leader' THEN 0 WHEN 'officer' THEN 1 WHEN 'elder' THEN 2 ELSE 3 END,joined_at",(cid,)).fetchall()
    return jsonify({"ok":True,"members":[{"userId":r["user_id"],"name":r["display_name"],"avatar":r["avatar"],"role":r["role"],"roleFa":ROLE_FA[r["role"]],"joinedAt":r["joined_at"],"trophies":r["trophies"]} for r in rows]})

@app.get("/api/clans/<int:cid>/requests")
@auth_required
def list_requests(cid):
    if not require_role(cid,"officer"): return json_error("دسترسی کافی نیست.",403)
    rows=db().execute("SELECT * FROM clan_requests WHERE clan_id=? AND status='pending' ORDER BY created_at",(cid,)).fetchall()
    return jsonify({"ok":True,"requests":[{"id":r["id"],"userId":r["user_id"],"name":r["display_name"],"avatar":r["avatar"],"message":r["message"],"createdAt":r["created_at"]} for r in rows]})

@app.post("/api/clans/<int:cid>/requests/<int:rid>")
@auth_required
def decide_request(cid,rid):
    if not require_role(cid,"officer"): return json_error("دسترسی کافی نیست.",403)
    data=request.get_json(silent=True) or {}; action=data.get("action")
    row=db().execute("SELECT * FROM clan_requests WHERE id=? AND clan_id=? AND status='pending'",(rid,cid)).fetchone()
    if not row: return json_error("درخواست پیدا نشد.",404)
    if action=="approve":
        if my_clan_id(row["user_id"]): return json_error("این کاربر اکنون عضو باشگاه دیگری است.",409)
        count=db().execute("SELECT COUNT(*) FROM clan_members WHERE clan_id=?",(cid,)).fetchone()[0]
        if count>=MAX_MEMBERS: return json_error("ظرفیت باشگاه تکمیل است.",409)
        try:
            db().execute("INSERT INTO clan_members(clan_id,user_id,display_name,avatar,role,joined_at) VALUES(?,?,?,?,?,?)",(cid,row["user_id"],row["display_name"],row["avatar"],"member",now()))
        except sqlite3.IntegrityError:
            db().rollback(); return json_error("این کاربر در حال حاضر عضو یک باشگاه است.",409)
    elif action!="reject": return json_error("عملیات نامعتبر است.")
    db().execute("UPDATE clan_requests SET status=? WHERE id=?",("approved" if action=="approve" else "rejected",rid)); db().commit()
    socketio.emit("clan:member_joined",{"userId":row["user_id"],"name":row["display_name"]},room=f"clan:{cid}")
    return jsonify({"ok":True})

@app.get("/api/clans/<int:cid>/chat")
@auth_required
def get_chat(cid):
    if not require_member(cid): return json_error("فقط اعضای باشگاه به چت دسترسی دارند.",403)
    before=request.args.get("before",type=int) or 2**63-1
    rows=db().execute("SELECT * FROM (SELECT * FROM clan_chat WHERE clan_id=? AND id<? ORDER BY id DESC LIMIT 60) ORDER BY id",(cid,before)).fetchall()
    return jsonify({"ok":True,"messages":[{"id":r["id"],"userId":r["user_id"],"name":r["display_name"],"avatar":r["avatar"],"message":r["message"],"createdAt":r["created_at"]} for r in rows]})

@app.post("/api/clans/<int:cid>/chat")
@auth_required
def post_chat(cid):
    if not require_member(cid): return json_error("فقط اعضای باشگاه می‌توانند پیام بفرستند.",403)
    uid=g.user["user_id"]; t=time.time()
    if t-_rate.get(uid,0)<2: return json_error("برای ارسال پیام کمی صبر کنید.",429)
    data=request.get_json(silent=True) or {}; message=clean(data.get("message"),CHAT_LIMIT)
    if not message: return json_error("متن پیام خالی است.")
    _rate[uid]=t
    cur=db().execute("INSERT INTO clan_chat(clan_id,user_id,display_name,avatar,message,created_at) VALUES(?,?,?,?,?,?)",(cid,uid,g.user["name"],g.user["avatar"],message,now()))
    db().commit()
    item={"id":cur.lastrowid,"userId":uid,"name":g.user["name"],"avatar":g.user["avatar"],"message":message,"createdAt":now()}
    socketio.emit("clan:chat",item,room=f"clan:{cid}")
    return jsonify({"ok":True,"message":item}),201

@app.get("/api/clans/leaderboard")
def leaderboard():
    rows=db().execute("""SELECT c.*,COUNT(m.id) members FROM clans c LEFT JOIN clan_members m ON m.clan_id=c.id
      WHERE c.is_public=1 GROUP BY c.id ORDER BY c.trophy DESC,c.wins DESC LIMIT 100""").fetchall()
    return jsonify({"ok":True,"clans":[{**clan_payload(r),"members":r["members"],"rank":i+1} for i,r in enumerate(rows)]})

@app.get("/api/me/clan")
@auth_required
def my_clan():
    cid=my_clan_id(g.user["user_id"])
    if not cid: return jsonify({"ok":True,"clan":None})
    c=clan_or_404(cid); m=member(cid)
    return jsonify({"ok":True,"clan":clan_payload(c),"myRole":m["role"],"myRoleFa":ROLE_FA[m["role"]]})

def current_week_key():
    return time.strftime("%G-W%V", time.gmtime())

def _insert_bracket_round(conn, week, winners, round_no):
    """Create a seeded knockout round. A bye is represented by a completed self-pair."""
    winners=list(winners)
    if len(winners)<2:
        return
    # Keep higher seeds apart; carry the highest seed through a bye when needed.
    bye = winners.pop(0) if len(winners)%2 else None
    pairs=[]
    for i in range(len(winners)//2):
        pairs.append((winners[i], winners[-1-i]))
    if bye is not None:
        pairs.insert(0,(bye, bye))
    for slot,(a,b) in enumerate(pairs):
        low,high=sorted((a,b))
        is_bye=(a==b)
        conn.execute("""INSERT OR IGNORE INTO clan_wars
          (week_key,clan_a,clan_b,created_at,status,round_no,slot_no,winner_clan_id)
          VALUES(?,?,?, ?,?,?,?,?)""",
          (week,low,high,now(),"finished" if is_bye else "scheduled",round_no,slot,a if is_bye else None))

def ensure_weekly_wars():
    """Create a weekly single-elimination bracket and advance completed rounds."""
    conn=db(); week=current_week_key()
    if not conn.execute("SELECT 1 FROM clan_wars WHERE week_key=? LIMIT 1",(week,)).fetchone():
        clubs=conn.execute("SELECT id FROM clans ORDER BY trophy DESC,wins DESC,id ASC").fetchall()
        ids=[r["id"] for r in clubs]
        if len(ids)<2:
            return
        _insert_bracket_round(conn,week,ids,1)
        conn.commit()
    advance_bracket(week,conn)

def advance_bracket(week,conn=None):
    """Advance winners only after every match in the current round has finished."""
    conn=conn or db()
    current=conn.execute("SELECT MAX(round_no) FROM clan_wars WHERE week_key=?",(week,)).fetchone()[0]
    if not current:
        return
    rows=conn.execute("SELECT * FROM clan_wars WHERE week_key=? AND round_no=? ORDER BY slot_no",(week,current)).fetchall()
    if not rows or any(r["status"]!="finished" for r in rows):
        return
    winners=[r["winner_clan_id"] for r in rows if r["winner_clan_id"]]
    if len(winners)<2:
        return  # weekly champion determined
    if conn.execute("SELECT 1 FROM clan_wars WHERE week_key=? AND round_no=? LIMIT 1",(week,current+1)).fetchone():
        return
    _insert_bracket_round(conn,week,winners,current+1)
    conn.commit()

@app.get("/api/clans/<int:cid>/wars")
def wars(cid):
    c=clan_or_404(cid)
    if not c: return json_error("باشگاه پیدا نشد.",404)
    token=request.headers.get("Authorization","").removeprefix("Bearer ").strip()
    user=verify_user(token)
    if not user or not member(cid,user["user_id"]): return json_error("فقط اعضای باشگاه به جدول جنگ‌ها دسترسی دارند.",403)
    ensure_weekly_wars()
    rows=db().execute("""SELECT w.*,a.name clan_a_name,b.name clan_b_name FROM clan_wars w
      JOIN clans a ON a.id=w.clan_a JOIN clans b ON b.id=w.clan_b
      WHERE w.clan_a=? OR w.clan_b=? ORDER BY w.round_no DESC,w.slot_no ASC LIMIT 60""",(cid,cid)).fetchall()
    return jsonify({"ok":True,"week":current_week_key(),"wars":[{"id":r["id"],"clanA":r["clan_a_name"],"clanB":r["clan_b_name"],"scoreA":r["score_a"],"scoreB":r["score_b"],"status":r["status"],"round":r["round_no"],"winnerClanId":r["winner_clan_id"],"bye":r["clan_a"]==r["clan_b"],"createdAt":r["created_at"],"gameId":r["game_id"]} for r in rows]})

@app.post("/internal/game-result")
def internal_game_result():
    """فقط سرور بازی با HMAC معتبر می‌تواند نتیجه را ثبت کند."""
    secret=os.environ.get("HOKM_CLUBS_SHARED_SECRET","")
    if not secret: return json_error("گزارش نتیجه پیکربندی نشده است.",503)
    raw=request.get_data(cache=True)
    supplied=request.headers.get("X-Hokm-Signature","")
    expected=hmac.new(secret.encode(),raw,hashlib.sha256).hexdigest()
    if not hmac.compare_digest(supplied,expected): return json_error("امضای سرور معتبر نیست.",401)
    data=request.get_json(silent=True) or {}
    game_id=clean(data.get("gameId"),100)
    players=data.get("players")
    winner=data.get("winnerTeam")
    scores=data.get("scores") or {}
    if not game_id or not isinstance(players,list) or len(players)!=4 or winner not in ("A","B"):
        return json_error("اطلاعات نتیجه معتبر نیست.")
    try:
        score_a=int(scores.get("A",0)); score_b=int(scores.get("B",0))
    except (TypeError,ValueError):
        return json_error("امتیازهای مسابقه معتبر نیست.")
    if not (0 <= score_a <= 13 and 0 <= score_b <= 13) or max(score_a,score_b) < 7 or score_a==score_b:
        return json_error("امتیاز نهایی مسابقه معتبر نیست.")
    if winner != ("A" if score_a>score_b else "B"):
        return json_error("تیم برنده با امتیاز نهایی مطابقت ندارد.")
    teams={"A":[],"B":[]}
    for item in players:
        if not isinstance(item,dict) or item.get("team") not in teams: return json_error("ترکیب تیم‌ها معتبر نیست.")
        uid=clean(item.get("userId"),100)
        if not uid: return json_error("شناسه بازیکن معتبر نیست.")
        teams[item["team"]].append(uid)
    if len(teams["A"])!=2 or len(teams["B"])!=2 or len(set(teams["A"]+teams["B"]))!=4:
        return json_error("هر تیم باید دو بازیکن یکتا داشته باشد.")
    ensure_weekly_wars()
    conn=sqlite3.connect(str(DB_PATH),timeout=10); conn.row_factory=sqlite3.Row
    try:
        if conn.execute("SELECT 1 FROM clan_wars WHERE game_id=?",(game_id,)).fetchone():
            return jsonify({"ok":True,"duplicate":True})
        memberships={}
        for uid in teams["A"]+teams["B"]:
            row=conn.execute("SELECT clan_id FROM clan_members WHERE user_id=?",(uid,)).fetchone()
            memberships[uid]=row["clan_id"] if row else None
        clan_a=set(memberships[u] for u in teams["A"])
        clan_b=set(memberships[u] for u in teams["B"])
        if None in clan_a or None in clan_b or len(clan_a)!=1 or len(clan_b)!=1 or clan_a==clan_b:
            return jsonify({"ok":True,"ignored":True,"reason":"players_not_from_two_clubs"})
        ca,cb=next(iter(clan_a)),next(iter(clan_b)); low,high=sorted((ca,cb))
        week=current_week_key()
        war=conn.execute("SELECT * FROM clan_wars WHERE week_key=? AND clan_a=? AND clan_b=? AND status='scheduled'",(week,low,high)).fetchone()
        if not war: return jsonify({"ok":True,"ignored":True,"reason":"no_scheduled_match"})
        team_a_score=int(scores.get("A",0) or 0); team_b_score=int(scores.get("B",0) or 0)
        score_a,score_b=(team_a_score,team_b_score) if ca==low else (team_b_score,team_a_score)
        winner_clan=ca if winner=="A" else cb; loser_clan=cb if winner=="A" else ca
        conn.execute("UPDATE clan_wars SET score_a=?,score_b=?,status='finished',game_id=?,winner_clan_id=? WHERE id=?",(score_a,score_b,game_id,winner_clan,war["id"]))
        conn.execute("UPDATE clans SET wins=wins+1,war_wins=war_wins+1,trophy=trophy+25 WHERE id=?",(winner_clan,))
        conn.execute("UPDATE clans SET losses=losses+1,war_losses=war_losses+1,trophy=MAX(0,trophy+5) WHERE id=?",(loser_clan,))
        conn.execute("UPDATE clan_members SET trophies=trophies+10 WHERE clan_id=? AND user_id IN (?,?)",(winner_clan,*teams[winner]))
        conn.commit()
        advance_bracket(week,conn)
        socketio.emit("clan:war_finished",{"warId":war["id"],"winnerClanId":winner_clan,"gameId":game_id},room=f"clan:{ca}")
        socketio.emit("clan:war_finished",{"warId":war["id"],"winnerClanId":winner_clan,"gameId":game_id},room=f"clan:{cb}")
        return jsonify({"ok":True,"warId":war["id"],"winnerClanId":winner_clan})
    finally: conn.close()

@socketio.on("connect")
def socket_connect(auth=None):
    token=(auth or {}).get("token") if isinstance(auth,dict) else None
    user=verify_user(token)
    if not user: return False
    from flask import request as req
    # شناسه کاربر به SID متصل می‌شود؛ اعتبارسنجی مجدد برای هر رویداد انجام می‌شود.
    socket_users[req.sid]=user["user_id"]

socket_users={}
@socketio.on("clan:join_room")
def socket_join(data):
    uid=socket_users.get(request.sid); cid=(data or {}).get("clanId")
    if not uid or not isinstance(cid,int) or not member(cid,uid): emit("clan:error",{"error":"دسترسی ندارید"}); return
    join_room(f"clan:{cid}"); emit("clan:room_joined",{"clanId":cid})
@socketio.on("clan:leave_room")
def socket_leave(data):
    cid=(data or {}).get("clanId")
    if isinstance(cid,int): leave_room(f"clan:{cid}")
@socketio.on("clan:typing")
def socket_typing(data):
    uid=socket_users.get(request.sid); cid=(data or {}).get("clanId")
    if uid and isinstance(cid,int) and member(cid,uid):
        emit("clan:typing",{"userId":uid,"name":verify_user(uid)["name"]},room=f"clan:{cid}",include_self=False)
@socketio.on("disconnect")
def socket_disconnect(): socket_users.pop(request.sid,None)

init_db()
if __name__=="__main__":
    socketio.run(app,host="0.0.0.0",port=int(os.environ.get("PORT",8082)))
