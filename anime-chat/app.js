"use strict";

/* Prototype: câu trả lời mẫu theo từ khóa.
   Khi nối API thật, thay hàm mockReply() bằng lời gọi backend
   trả về { text, emotion } — giao diện giữ nguyên. */

const EMOTION_LABELS = {
  neutral: "Bình thường",
  happy: "Vui",
  shy: "Ngại ngùng",
  surprised: "Ngạc nhiên",
  thinking: "Suy nghĩ",
  reading: "Đọc sách",
  skeptical: "Hoài nghi",
  waiting: "Chờ đợi",
  sad: "Buồn",
  pout: "Dỗi",
  love: "Thích",
  sleepy: "Buồn ngủ",
  hair: "Vuốt tóc",
};

/* Idle: lâu không có tương tác, Miu tự chuyển biểu cảm trung gian.
   Chỉnh nhanh khi demo bằng ?idle=3 (giây) trên URL. */
const IDLE_DELAY = Math.max(2, Number(new URLSearchParams(location.search).get("idle")) || 15) * 1000;
const IDLE_STEP = 9000;
const IDLE_SEQUENCE = [
  { emotion: "thinking", thought: "Hmm, bạn đang nghĩ gì vậy ta..." },
  { emotion: "reading", thought: "Trong lúc chờ, mình đọc sách một chút nha." },
  { emotion: "skeptical", thought: "Ủa, bạn đâu mất rồi? Hay đang trêu mình..." },
  { emotion: "waiting", thought: "Mình vẫn chờ nè, không vội đâu." },
  { emotion: "hair", thought: "Vuốt tóc gọn lại một chút..." },
  { emotion: "reading", thought: "Chương này hay ghê, đọc tiếp thôi." },
  { emotion: "sleepy", thought: "Hơi buồn ngủ rồi... bạn quay lại sớm nha." },
  { emotion: "thinking", thought: "Chắc bạn đang bận. Mình ngồi đây đợi vậy." },
];

const messagesEl = document.getElementById("messages");
const form = document.getElementById("composer");
const input = document.getElementById("input");
const sendBtn = document.getElementById("sendBtn");
const emotionPill = document.getElementById("emotionPill");
const chatStatus = document.getElementById("chatStatus");
const thoughtEl = document.getElementById("thought");

let busy = false;
let fallbackIndex = 0;
let idleTimer = null;
let idleInterval = null;
let idleIndex = 0;
let idleActive = false;
let currentEmotion = "neutral";

function idleStep() {
  const step = IDLE_SEQUENCE[idleIndex++ % IDLE_SEQUENCE.length];
  setEmotion(step.emotion);
  thoughtEl.textContent = step.thought;
  thoughtEl.hidden = false;
  chatStatus.textContent = "Miu đang chờ bạn...";
}

function startIdle() {
  if (busy) { scheduleIdle(); return; }
  idleActive = true;
  idleStep();
  idleInterval = setInterval(idleStep, IDLE_STEP);
}

function scheduleIdle() {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(startIdle, IDLE_DELAY);
}

/* Có tương tác mới: thoát idle, hẹn lại từ đầu. */
function poke(lookUp) {
  clearTimeout(idleTimer);
  clearInterval(idleInterval);
  if (idleActive) {
    idleActive = false;
    idleIndex = 0;
    thoughtEl.hidden = true;
    if (lookUp) setEmotion("neutral");
    chatStatus.textContent = "Prototype · câu trả lời mẫu, chưa nối API";
  }
  scheduleIdle();
}

/* Nạp ảnh theo giai đoạn: đầu trang chỉ neutral + blink (~64KB),
   biểu cảm idle nạp sau 1,2s, còn lại sau 3,5s hoặc khi cần ngay. */
function ensureImage(emotion) {
  const img = document.querySelector(`.character[data-emotion="${emotion}"]`);
  if (img && img.dataset.src) { img.src = img.dataset.src; delete img.dataset.src; }
}
function preloadEmotions(list) { list.forEach(ensureImage); }
setTimeout(() => preloadEmotions(["thinking", "reading", "skeptical", "waiting", "hair"]), 1200);
setTimeout(() => preloadEmotions(["happy", "shy", "surprised", "sad", "pout", "love", "sleepy"]), 3500);

function setEmotion(emotion) {
  ensureImage(emotion);
  currentEmotion = emotion;
  document.querySelectorAll(".character[data-emotion]").forEach((img) => {
    img.classList.toggle("is-active", img.dataset.emotion === emotion);
  });
  document.querySelectorAll("[data-set-emotion]").forEach((btn) => {
    btn.classList.toggle("is-active", btn.dataset.setEmotion === emotion);
  });
  emotionPill.textContent = EMOTION_LABELS[emotion] || emotion;
}

document.querySelectorAll("[data-set-emotion]").forEach((btn) => {
  btn.addEventListener("click", () => { poke(false); setEmotion(btn.dataset.setEmotion); });
});

function addMessage(text, who) {
  const el = document.createElement("div");
  el.className = "msg " + who;
  el.textContent = text;
  messagesEl.appendChild(el);
  messagesEl.scrollTop = messagesEl.scrollHeight;
  return el;
}

function normalize(text) {
  return text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d");
}

function mockReply(raw) {
  const t = normalize(raw);
  const has = (...words) => words.some((w) => t.includes(w));

  if (has("khong thich miu", "ghet miu"))
    return { emotion: "pout", text: "Ơ... bạn nói vậy mình dỗi thật đó. Hứ, mình quay đi đây, trừ khi bạn xin lỗi mình." };
  if (has("xinh", "de thuong", "dang yeu", "cute", "yeu qua", "thich miu"))
    return { emotion: "shy", text: "Ơ... bạn nói vậy làm mình ngại đó. Nhưng mà... cảm ơn bạn nhiều nha, mình vui lắm." };
  if (has("tin vui", "vui", "haha", "cuoi", "thanh cong", "duoc roi", "tuyet"))
    return { emotion: "happy", text: "Thật hả? Nghe bạn vui là mình cũng vui lây luôn! Kể mình nghe kỹ hơn đi, mình đang hóng nè." };
  if (has("that sao", "ngac nhien", "wow", "khong the tin", "bat ngo", "sao co the"))
    return { emotion: "surprised", text: "Ơ thật sao?! Mình không ngờ luôn đó. Rồi sao nữa, bạn kể tiếp đi!" };
  if (has("yeu miu", "thuong miu", "me miu", "om miu"))
    return { emotion: "love", text: "Thật không đó... bạn nói vậy tim mình đập nhanh luôn rồi nè. Mình cũng thương bạn nhiều lắm." };
  if (has("gian", "doi", "treu", "ghet miu", "khong thich miu"))
    return { emotion: "pout", text: "Hứ, bạn trêu mình hoài. Mình dỗi đó nha... trừ khi bạn kể mình nghe chuyện vui thì mình hết dỗi." };
  if (has("buon ngu", "ngu", "met qua", "oai"))
    return { emotion: "sleepy", text: "Ngáp... nghe bạn mệt là mình cũng buồn ngủ theo. Hay mình nghỉ một chút rồi nói tiếp nha?" };
  if (has("toc", "vuot toc", "no toc"))
    return { emotion: "hair", text: "Tóc mình hôm nay có gọn không? Mình vừa vuốt lại một chút đó, bạn thấy sao?" };
  if (has("sach", "doc truyen", "doc sach"))
    return { emotion: "reading", text: "Mình đang đọc dở một cuốn hay lắm. Bạn có cuốn nào tâm đắc không, giới thiệu mình với?" };
  if (has("nghi ngo", "khong tin", "that khong", "lua miu"))
    return { emotion: "skeptical", text: "Hmm... mình hơi hoài nghi đó nha. Bạn nói thật không, hay lại đang trêu mình vậy?" };
  if (has("suy nghi", "dang nghi", "nghi xem"))
    return { emotion: "thinking", text: "Để mình nghĩ cùng bạn nè. Chuyện này nhìn từ góc khác một chút, biết đâu lại rõ ra đó." };
  if (has("cho miu", "doi miu", "cho chut", "doi chut"))
    return { emotion: "waiting", text: "Ừm, mình chờ được mà. Bạn cứ từ từ, mình ngồi đây đợi bạn nè." };
  if (has("buon", "chan", "stress", "ap luc", "khoc", "met"))
    return { emotion: "sad", text: "Mình nghe nè. Hôm nay chắc bạn mệt nhiều rồi... cứ kể từ từ thôi, mình ở đây nghe hết, không vội đâu." };
  if (has("chao", "hello", "hi miu", "alo"))
    return { emotion: "happy", text: "Chào bạn! Mình là Miu nè. Hôm nay của bạn thế nào, có chuyện gì muốn kể mình nghe không?" };
  if (has("ten", "la ai", "gioi thieu"))
    return { emotion: "neutral", text: "Mình là Miu, 22 tuổi, thích trà đào, nghe nhạc nhẹ và nghe bạn kể chuyện mỗi ngày. Còn bạn, mình gọi bạn là gì được nè?" };
  if (has("cam on", "thank"))
    return { emotion: "shy", text: "Không có gì đâu mà... được nói chuyện với bạn là mình vui rồi." };
  if (has("tam biet", "bye", "di ngu", "ngu ngon"))
    return { emotion: "neutral", text: "Ừm, bạn nghỉ ngơi cho khỏe nha. Mai mình lại nói chuyện tiếp, mình chờ bạn đó. Ngủ ngon!" };
  if (has("an gi", "an com", "tra sua", "ca phe", "tra dao"))
    return { emotion: "happy", text: "Nhắc tới ăn uống là mình tỉnh hẳn! Mình mê trà đào nhất. Còn bạn, món tủ của bạn là gì?" };
  if (t.endsWith("?") || has("sao", "the nao", "vi sao", "tai sao"))
    return { emotion: "surprised", text: "Câu này hay nè, để mình nghĩ chút... Theo mình thì cứ thử nhìn từ phía nhẹ nhàng nhất trước, thường đáp án nằm ở đó đó. Bạn nghĩ sao?" };

  const fallbacks = [
    { emotion: "neutral", text: "Ừm, mình đang nghe nè. Bạn kể tiếp đi, đoạn này mình thấy thú vị đó." },
    { emotion: "happy", text: "Hihi, nói chuyện với bạn lúc nào cũng vui. Rồi sao nữa?" },
    { emotion: "neutral", text: "Mình hiểu ý bạn rồi. Mà nè, hôm nay bạn đã ăn uống đầy đủ chưa đó?" },
    { emotion: "shy", text: "Bạn kể chuyện cuốn ghê, mình nghe mà quên cả thời gian luôn..." },
  ];
  return fallbacks[fallbackIndex++ % fallbacks.length];
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function miuReply(userText) {
  busy = true;
  sendBtn.disabled = true;
  clearTimeout(idleTimer);
  clearInterval(idleInterval);
  idleActive = false;
  idleIndex = 0;
  thoughtEl.hidden = true;
  setEmotion("thinking");
  chatStatus.textContent = "Miu đang nghĩ...";

  const typing = document.createElement("div");
  typing.className = "msg miu typing";
  typing.innerHTML = "<i></i><i></i><i></i>";
  messagesEl.appendChild(typing);
  messagesEl.scrollTop = messagesEl.scrollHeight;

  await sleep(700 + Math.random() * 600);
  const reply = mockReply(userText);
  typing.remove();
  setEmotion(reply.emotion);
  chatStatus.textContent = "Miu đang nói...";

  const bubble = addMessage("", "miu");
  for (const ch of reply.text) {
    bubble.textContent += ch;
    messagesEl.scrollTop = messagesEl.scrollHeight;
    await sleep(16);
  }

  chatStatus.textContent = "Prototype · câu trả lời mẫu, chưa nối API";
  busy = false;
  sendBtn.disabled = false;
  input.focus();
  scheduleIdle();
}

function send(text) {
  const value = text.trim();
  if (!value || busy) return;
  addMessage(value, "user");
  miuReply(value);
}

form.addEventListener("submit", (e) => {
  e.preventDefault();
  send(input.value);
  input.value = "";
  input.style.height = "auto";
});

input.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    form.requestSubmit();
  }
});

input.addEventListener("input", () => {
  poke(true);
  input.style.height = "auto";
  input.style.height = Math.min(input.scrollHeight, 120) + "px";
});

document.getElementById("chips").addEventListener("click", (e) => {
  if (e.target.tagName === "BUTTON") send(e.target.textContent);
});

document.getElementById("clearBtn").addEventListener("click", () => {
  if (busy) return;
  messagesEl.innerHTML = "";
  setEmotion("neutral");
  greet();
});

function greet() {
  addMessage("Chào bạn, mình là Miu nè! Mình có 13 biểu cảm, biết chớp mắt, và sẽ đổi theo nội dung bạn nhắn. Nếu bạn để mình chờ lâu, mình sẽ tự suy nghĩ, mở sách đọc, vuốt tóc rồi chờ đợi đó — thử để yên khoảng 15 giây xem sao nhé.", "miu");
}

/* Chớp mắt ngẫu nhiên 2,4–5 giây/lần, thỉnh thoảng chớp đôi.
   Bỏ qua khi mắt đã nhắm sẵn (vui, buồn ngủ). */
const blinkLayer = document.getElementById("blinkLayer");
const NO_BLINK = new Set(["happy", "sleepy"]);
function blinkOnce() {
  if (!NO_BLINK.has(currentEmotion)) {
    blinkLayer.classList.add("is-blinking");
    setTimeout(() => blinkLayer.classList.remove("is-blinking"), 140);
    if (Math.random() < 0.18) {
      setTimeout(() => {
        blinkLayer.classList.add("is-blinking");
        setTimeout(() => blinkLayer.classList.remove("is-blinking"), 140);
      }, 280);
    }
  }
  setTimeout(blinkOnce, 2400 + Math.random() * 2600);
}
setTimeout(blinkOnce, 1800);

/* Parallax rất nhẹ theo chuột (6px), không chạy trên cảm ứng. */
if (matchMedia("(hover: hover) and (pointer: fine)").matches) {
  const wrap = document.getElementById("characterWrap");
  let raf = null;
  document.querySelector(".stage").addEventListener("pointermove", (e) => {
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = null;
      const r = wrap.getBoundingClientRect();
      wrap.style.setProperty("--px", (((e.clientX - r.left) / r.width) * 2 - 1).toFixed(3));
      wrap.style.setProperty("--py", (((e.clientY - r.top) / r.height) * 2 - 1).toFixed(3));
    });
  });
}

greet();
scheduleIdle();
