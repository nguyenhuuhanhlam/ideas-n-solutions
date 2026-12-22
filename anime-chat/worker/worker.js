// Worker nối Miu với Gemini (free tier) — chạy trên Cloudflare Workers.
// App gửi POST { "message": "...", "history": [{role, text}, ...] }
// kèm Authorization: Bearer <RELAY_TOKEN>.
// Worker giữ GEMINI_API_KEY ở phía server, gọi Gemini với system prompt
// nhân vật Miu và ép trả JSON { text, emotion } thuộc 17 biểu cảm.
//
// Biến môi trường (Settings > Variables and Secrets của Worker):
//   GEMINI_API_KEY  (secret) — lấy miễn phí ở Google AI Studio, không cần thẻ
//   RELAY_TOKEN     (secret) — chuỗi bí mật tự chọn, dán cùng giá trị vào app
//   ANAM_API_KEY    (secret) — key Anam Lab, cho cuộc gọi video trực tiếp
//   ANAM_PERSONA_ID (tùy chọn) — mặc định persona Miu đã tạo trên Anam
//   GEMINI_MODEL    (tùy chọn) — mặc định gemini-3.5-flash-lite
//   ALLOWED_ORIGIN  (tùy chọn) — mặc định https://nguyenhuuhanhlam.github.io
//
// Cách dựng: xem README.md cùng thư mục.

const EMOTIONS = [
  "neutral", "happy", "shy", "surprised", "thinking", "reading",
  "skeptical", "waiting", "sad", "pout", "love", "sleepy", "hair",
  "tongue", "wink", "smirk", "laugh",
];

const SYSTEM_PROMPT = `Bạn là Miu, 20 tuổi, một cô gái trưởng thành, điềm tĩnh và ấm áp.
Tính cách: thích đọc sách, nghe nhạc nhẹ, trà đào; nói chuyện tử tế, tiết chế,
không trẻ con, không nhí nhảnh quá mức, thỉnh thoảng tinh nghịch vừa phải.
Xưng "mình", gọi người đối thoại là "bạn". Trả lời bằng tiếng Việt,
ngắn gọn 1-3 câu, tự nhiên như nhắn tin, không dùng emoji.
Chọn emotion phù hợp nhất với câu trả lời trong danh sách cho phép.
Luôn trả về đúng JSON theo schema, không thêm chữ nào ngoài JSON.`;

const rateMap = new Map(); // ip -> [timestamps], giới hạn mềm theo phút

function corsHeaders(origin, allowed) {
  return {
    "Access-Control-Allow-Origin": origin === allowed ? origin : allowed,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    Vary: "Origin",
  };
}

function json(body, status, headers) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...headers, "Content-Type": "application/json; charset=utf-8" },
  });
}

export default {
  async fetch(request, env) {
    const allowed = env.ALLOWED_ORIGIN || "https://nguyenhuuhanhlam.github.io";
    const origin = request.headers.get("Origin") || "";
    const cors = corsHeaders(origin, allowed);

    if (request.method === "OPTIONS") return new Response(null, { headers: cors });
    if (request.method !== "POST") {
      return json({ error: "Gửi POST {message, history}" }, 405, cors);
    }
    if (origin && origin !== allowed && !origin.startsWith("http://127.0.0.1") && !origin.startsWith("http://localhost")) {
      return json({ error: "Origin không được phép" }, 403, cors);
    }
    if (env.RELAY_TOKEN && request.headers.get("Authorization") !== `Bearer ${env.RELAY_TOKEN}`) {
      return json({ error: "Sai token" }, 401, cors);
    }
    // Cuộc gọi video Anam: đổi ANAM_API_KEY lấy session token ngắn hạn.
    // App gọi POST <worker>/anam-session, cùng RELAY_TOKEN như chat text.
    if (new URL(request.url).pathname.endsWith("/anam-session")) {
      if (!env.ANAM_API_KEY) {
        return json({ error: "Worker chưa đặt ANAM_API_KEY" }, 500, cors);
      }
      const ipA = request.headers.get("CF-Connecting-IP") || "unknown";
      const nowA = Date.now();
      const hitsA = (rateMap.get("anam:" + ipA) || []).filter((t) => nowA - t < 3600000);
      if (hitsA.length >= 12) return json({ error: "Quá nhiều phiên gọi trong một giờ" }, 429, cors);
      hitsA.push(nowA);
      rateMap.set("anam:" + ipA, hitsA);
      let respA;
      try {
        respA = await fetch("https://api.anam.ai/v1/auth/session-token", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${env.ANAM_API_KEY}`,
          },
          body: JSON.stringify({
            personaConfig: {
              personaId: env.ANAM_PERSONA_ID || "36c3d701-31d5-4efd-9c21-a59a6f183f19",
            },
          }),
        });
      } catch (e) {
        return json({ error: "Không gọi được Anam" }, 502, cors);
      }
      const dataA = await respA.json().catch(() => null);
      if (!respA.ok || !dataA || !dataA.sessionToken) {
        return json({ error: `Anam trả HTTP ${respA.status}` }, 502, cors);
      }
      return json({ sessionToken: dataA.sessionToken }, 200, cors);
    }

    if (!env.GEMINI_API_KEY) {
      return json({ error: "Worker chưa đặt GEMINI_API_KEY" }, 500, cors);
    }

    // Giới hạn mềm: 20 tin/phút/IP (chống lạm dụng hạn mức free).
    const ip = request.headers.get("CF-Connecting-IP") || "unknown";
    const now = Date.now();
    const hits = (rateMap.get(ip) || []).filter((t) => now - t < 60000);
    if (hits.length >= 20) return json({ error: "Gửi quá nhanh, chờ một phút" }, 429, cors);
    hits.push(now);
    rateMap.set(ip, hits);

    let body;
    try { body = await request.json(); } catch (e) {
      return json({ error: "Body không phải JSON" }, 400, cors);
    }
    const message = String(body.message || "").trim().slice(0, 500);
    if (!message) return json({ error: "Thiếu message" }, 400, cors);
    const history = Array.isArray(body.history) ? body.history.slice(-10) : [];

    const contents = [];
    for (const turn of history) {
      const text = String(turn.text || "").slice(0, 500);
      if (!text) continue;
      contents.push({
        role: turn.role === "miu" ? "model" : "user",
        parts: [{ text }],
      });
    }
    contents.push({ role: "user", parts: [{ text: message }] });

    const model = env.GEMINI_MODEL || "gemini-3.5-flash-lite";
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
    let resp;
    try {
      resp = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": env.GEMINI_API_KEY,
        },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
          contents,
          generationConfig: {
            temperature: 0.9,
            maxOutputTokens: 300,
            responseMimeType: "application/json",
            responseSchema: {
              type: "OBJECT",
              properties: {
                text: { type: "STRING" },
                emotion: { type: "STRING", enum: EMOTIONS },
              },
              required: ["text", "emotion"],
            },
          },
        }),
      });
    } catch (e) {
      return json({ error: "Không gọi được Gemini" }, 502, cors);
    }

    if (resp.status === 429) {
      return json({ error: "Hết hạn mức miễn phí hôm nay", quota: true }, 429, cors);
    }
    if (!resp.ok) {
      return json({ error: `Gemini trả HTTP ${resp.status}` }, 502, cors);
    }

    const data = await resp.json().catch(() => null);
    const raw = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("") || "";
    let parsed;
    try { parsed = JSON.parse(raw); } catch (e) {
      return json({ error: "Gemini trả nội dung không đọc được" }, 502, cors);
    }
    const text = String(parsed.text || "").trim().slice(0, 600);
    const emotion = EMOTIONS.includes(parsed.emotion) ? parsed.emotion : "neutral";
    if (!text) return json({ error: "Gemini trả câu rỗng" }, 502, cors);
    return json({ text, emotion }, 200, cors);
  },
};
