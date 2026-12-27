//! A single-line text field without the drawing, in the spirit of
//! Smooth's `core/edit.rs` (learned, not copied). Positions count
//! characters, not bytes. The IME composition (preedit) is kept apart
//! from the committed text and only merged for display, so cancelling
//! a composition never touches the value.

#[derive(Clone, Debug, Default, PartialEq)]
pub struct TextBox {
    pub text: String,
    pub caret: usize,
    /// The other end of the selection.
    pub anchor: usize,
    /// Active input-method composition: (text, caret inside it).
    pub preedit: Option<(String, usize)>,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Move {
    Left,
    Right,
    WordLeft,
    WordRight,
    Start,
    End,
}

impl TextBox {
    pub fn new(text: &str) -> Self {
        let n = text.chars().count();
        Self {
            text: text.to_string(),
            caret: n,
            anchor: n,
            preedit: None,
        }
    }

    pub fn len(&self) -> usize {
        self.text.chars().count()
    }

    pub fn selection(&self) -> (usize, usize) {
        (self.caret.min(self.anchor), self.caret.max(self.anchor))
    }

    pub fn selected(&self) -> String {
        let (a, b) = self.selection();
        self.text.chars().skip(a).take(b - a).collect()
    }

    pub fn select_all(&mut self) {
        self.anchor = 0;
        self.caret = self.len();
    }

    fn delete_selection(&mut self) -> bool {
        let (a, b) = self.selection();
        if a == b {
            return false;
        }
        self.text = self
            .text
            .chars()
            .take(a)
            .chain(self.text.chars().skip(b))
            .collect();
        self.caret = a;
        self.anchor = a;
        true
    }

    pub fn insert(&mut self, s: &str) {
        self.delete_selection();
        let at = self.caret;
        let mut out: String = self.text.chars().take(at).collect();
        out.push_str(s);
        out.extend(self.text.chars().skip(at));
        self.text = out;
        self.caret = at + s.chars().count();
        self.anchor = self.caret;
    }

    pub fn backspace(&mut self) {
        if self.delete_selection() {
            return;
        }
        if self.caret > 0 {
            let at = self.caret;
            self.text = self
                .text
                .chars()
                .take(at - 1)
                .chain(self.text.chars().skip(at))
                .collect();
            self.caret = at - 1;
            self.anchor = self.caret;
        }
    }

    pub fn delete(&mut self) {
        if self.delete_selection() {
            return;
        }
        let at = self.caret;
        if at < self.len() {
            self.text = self
                .text
                .chars()
                .take(at)
                .chain(self.text.chars().skip(at + 1))
                .collect();
        }
    }

    fn word_left(&self, from: usize) -> usize {
        let chars: Vec<char> = self.text.chars().collect();
        let mut i = from.min(chars.len());
        while i > 0 && chars[i - 1].is_whitespace() {
            i -= 1;
        }
        while i > 0 && !chars[i - 1].is_whitespace() {
            i -= 1;
        }
        i
    }

    fn word_right(&self, from: usize) -> usize {
        let chars: Vec<char> = self.text.chars().collect();
        let mut i = from.min(chars.len());
        while i < chars.len() && !chars[i].is_whitespace() {
            i += 1;
        }
        while i < chars.len() && chars[i].is_whitespace() {
            i += 1;
        }
        i
    }

    pub fn move_caret(&mut self, m: Move, extend: bool) {
        // Left/Right first collapse a selection to its edge.
        let (a, b) = self.selection();
        if !extend && a != b {
            match m {
                Move::Left => {
                    self.caret = a;
                    self.anchor = a;
                    return;
                }
                Move::Right => {
                    self.caret = b;
                    self.anchor = b;
                    return;
                }
                _ => {}
            }
        }
        let target = match m {
            Move::Left => self.caret.saturating_sub(1),
            Move::Right => (self.caret + 1).min(self.len()),
            Move::WordLeft => self.word_left(self.caret),
            Move::WordRight => self.word_right(self.caret),
            Move::Start => 0,
            Move::End => self.len(),
        };
        self.caret = target;
        if !extend {
            self.anchor = target;
        }
    }

    pub fn set_caret(&mut self, at: usize, extend: bool) {
        self.caret = at.min(self.len());
        if !extend {
            self.anchor = self.caret;
        }
    }

    pub fn composing(&self) -> bool {
        self.preedit
            .as_ref()
            .is_some_and(|(text, _)| !text.is_empty())
    }

    pub fn set_preedit(&mut self, text: &str, cursor: usize) {
        if text.is_empty() {
            self.preedit = None;
        } else {
            self.preedit = Some((text.to_string(), cursor.min(text.chars().count())));
        }
    }

    pub fn commit_preedit(&mut self, text: &str) {
        self.preedit = None;
        if !text.is_empty() {
            self.insert(text);
        }
    }

    /// Text as drawn: the composition inserted at the caret, replacing
    /// any selection.
    pub fn display_text(&self) -> String {
        let Some((preedit, _)) = self.preedit.as_ref().filter(|(t, _)| !t.is_empty()) else {
            return self.text.clone();
        };
        let (a, b) = self.selection();
        let mut out: String = self.text.chars().take(a).collect();
        out.push_str(preedit);
        out.extend(self.text.chars().skip(b));
        out
    }

    /// Caret position inside `display_text()`, in characters.
    pub fn display_caret(&self) -> usize {
        match self.preedit.as_ref().filter(|(t, _)| !t.is_empty()) {
            Some((_, cursor)) => self.selection().0 + cursor,
            None => self.caret,
        }
    }

    /// Character range of the composition inside `display_text()`.
    pub fn preedit_range(&self) -> Option<(usize, usize)> {
        let (preedit, _) = self.preedit.as_ref().filter(|(t, _)| !t.is_empty())?;
        let start = self.selection().0;
        Some((start, start + preedit.chars().count()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn insert_and_delete() {
        let mut t = TextBox::new("hello");
        t.insert("!");
        assert_eq!(t.text, "hello!");
        t.backspace();
        assert_eq!(t.text, "hello");
        t.move_caret(Move::Start, false);
        t.delete();
        assert_eq!(t.text, "ello");
        assert_eq!(t.caret, 0);
    }

    #[test]
    fn selection_replace_and_collapse() {
        let mut t = TextBox::new("hello world");
        t.select_all();
        assert_eq!(t.selected(), "hello world");
        t.insert("hi");
        assert_eq!(t.text, "hi");
        let mut t = TextBox::new("hello");
        t.set_caret(1, false);
        t.move_caret(Move::Right, true);
        t.move_caret(Move::Right, true);
        assert_eq!(t.selected(), "el");
        t.move_caret(Move::Left, false);
        assert_eq!(t.caret, 1);
    }

    #[test]
    fn word_moves() {
        let mut t = TextBox::new("foo bar  baz");
        t.move_caret(Move::WordLeft, false);
        assert_eq!(t.caret, 9);
        t.move_caret(Move::WordLeft, false);
        assert_eq!(t.caret, 4);
        t.move_caret(Move::Start, false);
        t.move_caret(Move::WordRight, false);
        assert_eq!(t.caret, 4);
    }

    #[test]
    fn preedit_display_and_commit() {
        let mut t = TextBox::new("xin ");
        t.set_preedit("chao", 4);
        assert_eq!(t.display_text(), "xin chao");
        assert_eq!(t.display_caret(), 8);
        assert_eq!(t.preedit_range(), Some((4, 8)));
        assert_eq!(t.text, "xin ");
        t.commit_preedit("chào");
        assert_eq!(t.text, "xin chào");
        assert_eq!(t.caret, 8);
        assert!(!t.composing());
    }

    #[test]
    fn vietnamese_chars_not_bytes() {
        let mut t = TextBox::new("học máy");
        assert_eq!(t.len(), 7);
        t.backspace();
        assert_eq!(t.text, "học má");
    }
}
