"use strict";

/* Prototype: câu trả lời mẫu theo từ khóa.
   Khi nối API thật, thay hàm mockReply() bằng lời gọi backend
   trả về { text, emotion } — giao diện giữ nguyên. */

const EMOTION_LABELS = {
  neutral: "Bình thường", happy: "Vui", shy: "Ngại ngùng", surprised: "Ngạc nhiên",
  thinking: "Suy nghĩ", reading: "Đọc sách", skeptical: "Hoài nghi",
  waiting: "Chờ đợi", sad: "Buồn", pout: "Không hài lòng",
  love: "Ấm áp", sleepy: "Mệt", hair: "Vuốt tóc",
  tongue: "Thè lưỡi trêu", wink: "Nháy mắt", smirk: "Cười mỉm", laugh: "Cười tươi",
};

/* Idle: lâu không tương tác, Miu chuyển trạng thái trung gian điềm tĩnh.
   Demo nhanh bằng ?idle=3 trên URL. */
const IDLE_DELAY = Math.max(2, Number(new URLSearchParams(location.search).get("idle")) || 15) * 1000;
const IDLE_SEQUENCE = [
  { emotion: "thinking", thought: "Không biết bạn đang bận việc gì..." },
  { emotion: "reading", thought: "Trong lúc chờ, mình đọc tiếp chương này." },
  { emotion: "waiting", thought: "Mình vẫn ở đây, bạn cứ thong thả." },
  { emotion: "hair", thought: null },
  { emotion: "reading", thought: "Đoạn này viết hay thật." },
  { emotion: "sleepy", thought: "Hơi muộn rồi, nhưng mình chưa muốn ngủ." },
];

const messagesEl = document.getElementById("messages");
const form = document.getElementById("composer");
const input = document.getElementById("input");
const sendBtn = document.getElementById("sendBtn");
const emotionPill = document.getElementById("emotionPill");
const chatStatus = document.getElementById("chatStatus");
const thoughtEl = document.getElementById("thought");
const blinkLayer = document.getElementById("blinkLayer");
let currentEmotion = "neutral";

let busy = false;
let fallbackIndex = 0;
let idleTimer = null, idleInterval = null, idleIndex = 0, idleActive = false;

function idleStep() {
  const step = IDLE_SEQUENCE[idleIndex++ % IDLE_SEQUENCE.length];
  setEmotion(step.emotion);
  thoughtEl.hidden = !step.thought;
  if (step.thought) thoughtEl.textContent = step.thought;
}
function scheduleIdle() {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    if (busy) { scheduleIdle(); return; }
    idleActive = true; idleStep();
    idleInterval = setInterval(idleStep, 9000);
  }, IDLE_DELAY);
}
function poke(lookUp) {
  clearTimeout(idleTimer); clearInterval(idleInterval);
  if (idleActive) {
    idleActive = false; idleIndex = 0; thoughtEl.hidden = true;
    if (lookUp) setEmotion("neutral");
  }
  scheduleIdle();
}

function setEmotion(emotion) {
  currentEmotion = emotion;
  if (emotion !== "neutral") blinkLayer.classList.remove("is-blinking");
  document.querySelectorAll(".character").forEach((img) => {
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
    return { emotion: "pout", text: "Nghe vậy mình cũng hơi chạnh lòng. Nếu mình làm gì chưa phải, bạn cứ nói thẳng để mình sửa." };
  if (has("xinh", "de thuong", "dang yeu", "cute", "thich miu"))
    return { emotion: "shy", text: "Cảm ơn bạn. Được khen như vậy, mình cũng thấy vui cả buổi." };
  if (has("tin vui", "vui", "cuoi", "thanh cong", "duoc roi", "tuyet"))
    return { emotion: "happy", text: "Nghe bạn vui là mình yên tâm rồi. Kể mình nghe thêm đi, chuyện gì khiến bạn phấn khởi vậy?" };
  if (has("that sao", "ngac nhien", "wow", "khong the tin", "bat ngo", "sao co the"))
    return { emotion: "surprised", text: "Thật sao? Mình không ngờ tới luôn. Rồi sau đó thế nào?" };
  if (has("yeu miu", "thuong miu", "me miu", "om miu"))
    return { emotion: "love", text: "Bạn nói vậy làm mình ấm lòng. Mình cũng quý những lúc được trò chuyện với bạn như thế này." };
  if (has("the luoi", "treu miu", "treu nhau"))
    return { emotion: "tongue", text: "Thôi, mình trêu lại bạn một chút cho huề nhé." };
  if (has("nhay mat", "wink"))
    return { emotion: "wink", text: "Chuyện này chỉ hai đứa mình biết thôi đấy." };
  if (has("bi mat", "bat mi", "tiet lo"))
    return { emotion: "smirk", text: "Mình biết một điều thú vị, nhưng chưa nói đâu. Bạn đoán thử xem?" };
  if (has("haha", "buon cuoi", "hai huoc", "cay cuoi"))
    return { emotion: "laugh", text: "Bạn làm mình cười thật rồi đấy. Kể tiếp đi, mình đang nghe." };
  if (has("gian", "treu", "doi miu"))
    return { emotion: "pout", text: "Bạn lại trêu mình rồi. Thôi được, lần này mình bỏ qua." };
  if (has("buon ngu", "met qua", "oai", "thuc khuya"))
    return { emotion: "sleepy", text: "Nghe bạn mệt, mình cũng thấy ngày dài hơn. Hay mình nghỉ một lát rồi nói tiếp?" };
  if (has("toc", "vuot toc", "no toc"))
    return { emotion: "hair", text: "Tóc mình hôm nay trông ổn không? Mình vừa vén lại cho gọn." };
  if (has("sach", "doc truyen", "doc sach"))
    return { emotion: "reading", text: "Mình đang đọc dở một cuốn khá hay. Gần đây bạn có đọc gì không?" };
  if (has("nghi ngo", "khong tin", "that khong", "lua miu"))
    return { emotion: "skeptical", text: "Mình hơi hoài nghi đấy. Bạn nói thật, hay đang thử mình vậy?" };
  if (has("suy nghi", "dang nghi", "nghi xem", "phan van"))
    return { emotion: "thinking", text: "Để mình nghĩ cùng bạn. Nhìn từ một góc khác, biết đâu mọi thứ rõ ràng hơn." };
  if (has("cho miu", "doi miu", "cho chut", "doi chut"))
    return { emotion: "waiting", text: "Ừ, mình chờ được. Bạn cứ xử lý xong việc của mình đi." };
  if (has("buon", "chan", "stress", "ap luc", "khoc", "met"))
    return { emotion: "sad", text: "Mình nghe đây. Hôm nay chắc bạn đã cố gắng nhiều rồi, cứ kể từ từ thôi." };
  if (has("chao", "hello", "hi miu", "alo"))
    return { emotion: "happy", text: "Chào bạn. Hôm nay của bạn thế nào?" };
  if (has("ten", "la ai", "gioi thieu"))
    return { emotion: "neutral", text: "Mình là Miu, 22 tuổi. Mình thích đọc sách, nghe nhạc nhẹ và những cuộc trò chuyện tử tế. Còn bạn, mình nên gọi bạn thế nào?" };
  if (has("cam on", "thank"))
    return { emotion: "shy", text: "Không có gì đâu. Được trò chuyện với bạn là mình vui rồi." };
  if (has("tam biet", "bye", "di ngu", "ngu ngon"))
    return { emotion: "neutral", text: "Ừ, bạn nghỉ ngơi cho khỏe. Mai mình lại nói chuyện tiếp." };
  if (has("an gi", "an com", "tra sua", "ca phe", "tra dao"))
    return { emotion: "happy", text: "Mình vẫn mê trà đào nhất. Còn bạn, món quen thuộc của bạn là gì?" };
  if (t.endsWith("?") || has("sao", "the nao", "vi sao", "tai sao"))
    return { emotion: "thinking", text: "Câu này đáng nghĩ đấy. Theo mình, cứ bắt đầu từ phía nhẹ nhàng nhất trước. Bạn thấy sao?" };

  const fallbacks = [
    { emotion: "neutral", text: "Ừ, mình đang nghe. Bạn kể tiếp đi." },
    { emotion: "happy", text: "Nói chuyện với bạn lúc nào cũng dễ chịu. Rồi sao nữa?" },
    { emotion: "neutral", text: "Mình hiểu ý bạn. Hôm nay bạn đã ăn uống đầy đủ chưa?" },
    { emotion: "thinking", text: "Để mình ngẫm lại điều bạn vừa nói một chút." },
  ];
  return fallbacks[fallbackIndex++ % fallbacks.length];
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function miuReply(userText) {
  busy = true;
  sendBtn.disabled = true;
  poke(false);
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
  addMessage("Chào bạn, mình là Miu. Đây là bản prototype — mình trả lời bằng câu mẫu và đổi biểu cảm theo nội dung bạn nhắn. Bạn cứ kể chuyện của mình, hoặc thử các biểu cảm ở bên kia.", "miu");
}

/* Chớp mắt mẫu cho biểu cảm neutral: lớp mắt nhắm căn khớp từ chính ảnh
   neutral, chỉ hiện vùng mắt, chớp ngẫu nhiên 2,4-5,2 giây, thỉnh thoảng
   chớp đôi. Các biểu cảm khác chưa gắn, chờ duyệt mẫu này. */
function blinkOnce() {
  if (currentEmotion !== "neutral" || document.hidden) return;
  blinkLayer.classList.add("is-blinking");
  setTimeout(() => blinkLayer.classList.remove("is-blinking"), 140);
}
(function scheduleBlink() {
  setTimeout(() => {
    blinkOnce();
    if (Math.random() < 0.15) setTimeout(blinkOnce, 320);
    scheduleBlink();
  }, 2400 + Math.random() * 2800);
})();

greet();
scheduleIdle();
