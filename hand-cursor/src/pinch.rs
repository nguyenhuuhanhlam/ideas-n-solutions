//! Pinch-to-click detection from the thumb-tip to index-tip distance.
//! Thresholds follow touchless-mac (MIT): press under 2.5 cm for 2 frames,
//! re-arm only after opening past 5 cm, so holding a pinch clicks once.

const PRESS_M: f32 = 0.025;
const RELEASE_M: f32 = 0.05;
const PRESS_FRAMES: u32 = 2;

#[derive(Default)]
pub struct Pinch {
    closed_for: u32,
    down: bool,
}

impl Pinch {
    /// Feed one distance (metres). Returns true on the frame the click fires.
    pub fn update(&mut self, distance_m: f32) -> bool {
        self.closed_for = if distance_m < PRESS_M {
            self.closed_for + 1
        } else {
            0
        };
        if !self.down && self.closed_for >= PRESS_FRAMES {
            self.down = true;
            return true;
        }
        if self.down && distance_m > RELEASE_M {
            self.down = false;
        }
        false
    }

    /// True while a pinch is held (cursor stays frozen).
    pub fn is_down(&self) -> bool {
        self.down
    }

    pub fn reset(&mut self) {
        self.closed_for = 0;
        self.down = false;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fires_once_after_two_closed_frames() {
        let mut pinch = Pinch::default();
        assert!(!pinch.update(0.01));
        assert!(pinch.update(0.01));
        assert!(!pinch.update(0.01), "holding must not fire again");
        assert!(pinch.is_down());
    }

    #[test]
    fn single_closed_frame_does_not_fire() {
        let mut pinch = Pinch::default();
        assert!(!pinch.update(0.01));
        assert!(!pinch.update(0.08));
        assert!(!pinch.update(0.01));
    }

    #[test]
    fn rearms_only_after_opening_wide() {
        let mut pinch = Pinch::default();
        pinch.update(0.01);
        assert!(pinch.update(0.01));
        pinch.update(0.04); // in between: still down
        assert!(!pinch.update(0.01) && !pinch.update(0.01));
        pinch.update(0.06); // opened wide: re-armed
        pinch.update(0.01);
        assert!(pinch.update(0.01));
    }
}
