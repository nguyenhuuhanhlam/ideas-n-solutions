//! hand-cursor — prototype: move the cursor with your hand, pinch to click.
//!
//! Pipeline: nokhwa (camera) -> MediaPipe palm + hand-landmark ONNX models
//! via ort -> index-knuckle position -> One Euro smoothing -> Win32 cursor.
//! Models are embedded in the exe; see scripts/download-models.ps1.

mod camera;
mod hand;
mod mouse;
mod pinch;
mod steer;

use camera::Webcam;
use hand::{Detector, Result, Tracker, INDEX_KNUCKLE, INDEX_TIP, THUMB_TIP};
use mouse::{Mouse, PauseKey};
use pinch::Pinch;
use std::collections::VecDeque;
use std::io::Write;
use std::time::Instant;
use steer::{ReachBox, Steering};

const PALM_MODEL: &[u8] = include_bytes!("../models/palm.onnx");
const HAND_MODEL: &[u8] = include_bytes!("../models/hand.onnx");

/// Click lands where the cursor was this many frames ago, before the fingers
/// closing dragged the hand (same idea as touchless-mac).
const CURSOR_HISTORY: usize = 6;

struct Options {
    camera: u32,
    speed: f32,
    click: bool,
    dry_run: bool,
    check: bool,
}

const USAGE: &str = "\
hand-cursor — move the cursor with your hand, pinch (thumb + index) to click.

Usage: hand-cursor [--camera N] [--speed F] [--no-click] [--dry-run]

  --camera N   camera index (default 0)
  --speed F    hand travel multiplier (default 1.0; higher = less travel)
  --no-click   move only, pinch does not click
  --dry-run    track and report only, never touch the real cursor
  --check      load models + ONNX Runtime, run one blank frame, exit

While running: F8 pauses/resumes, Ctrl+C stops.
Hold your hand up facing the camera, fingers up, inside the frame.";

fn parse_args() -> std::result::Result<Option<Options>, String> {
    let mut options = Options {
        camera: 0,
        speed: 1.0,
        click: true,
        dry_run: false,
        check: false,
    };
    let mut args = std::env::args().skip(1);
    while let Some(arg) = args.next() {
        match arg.as_str() {
            "--help" | "-h" => return Ok(None),
            "--no-click" => options.click = false,
            "--dry-run" => options.dry_run = true,
            "--check" => options.check = true,
            "--camera" => {
                let value = args.next().ok_or("--camera needs a number")?;
                options.camera = value.parse().map_err(|_| "--camera needs a number")?;
            }
            "--speed" => {
                let value = args.next().ok_or("--speed needs a number")?;
                options.speed = value.parse().map_err(|_| "--speed needs a number")?;
                if options.speed <= 0.0 {
                    return Err("--speed must be positive".into());
                }
            }
            other => return Err(format!("unknown argument: {other}\n\n{USAGE}")),
        }
    }
    Ok(Some(options))
}

fn main() {
    let options = match parse_args() {
        Ok(Some(options)) => options,
        Ok(None) => {
            println!("{USAGE}");
            return;
        }
        Err(message) => {
            eprintln!("{message}");
            std::process::exit(2);
        }
    };
    if let Err(error) = run(&options) {
        eprintln!("\nerror: {error}");
        std::process::exit(1);
    }
}

fn run(options: &Options) -> Result<()> {
    let detector = Detector::new(PALM_MODEL, HAND_MODEL)?;
    let mut tracker = Tracker::new(detector);
    if options.check {
        let blank = image::RgbImage::new(640, 480);
        let found = tracker.see(&blank)?;
        println!(
            "check ok: models + ONNX Runtime loaded, blank frame -> {}",
            if found.is_some() {
                "hand?!"
            } else {
                "no hand (expected)"
            }
        );
        return Ok(());
    }
    let mut camera = Webcam::open(options.camera)?;
    let mouse = Mouse::new(options.dry_run);
    let (screen_w, screen_h) = mouse.screen_size();
    let reach = ReachBox::DEFAULT.with_speed(options.speed);
    let mut steering = Steering::new(reach, screen_w, screen_h);
    let mut pinch = Pinch::default();
    let mut pause_key = PauseKey::new();
    let mut paused = false;
    let mut history: VecDeque<(f32, f32)> = VecDeque::new();

    println!(
        "screen {screen_w}x{screen_h} | move: hand | click: pinch{} | F8 pause | Ctrl+C stop",
        if options.click && !options.dry_run {
            ""
        } else {
            " (off)"
        }
    );

    let mut previous = Instant::now();
    let mut status_at = Instant::now();
    let mut frames: u32 = 0;
    let mut hand_visible = false;

    loop {
        if pause_key.toggled() {
            paused = !paused;
            println!("\n[{}]", if paused { "paused" } else { "resumed" });
            steering.lost();
            pinch.reset();
            history.clear();
        }

        let frame = camera.grab()?;
        let now = Instant::now();
        let dt = now.duration_since(previous).as_secs_f32().max(1e-3);
        previous = now;
        frames += 1;

        if paused {
            continue;
        }

        match tracker.see(&frame)? {
            Some(hand) => {
                if !hand_visible {
                    println!("\nhand found (confidence {:.2})", hand.confidence);
                }
                hand_visible = true;

                let cursor = steering.aim(hand.points[INDEX_KNUCKLE], frame.width() as f32, dt);
                history.push_back(cursor);
                if history.len() > CURSOR_HISTORY {
                    history.pop_front();
                }

                let pinch_m = hand.distance_m(THUMB_TIP, INDEX_TIP);
                let fired = options.click && pinch.update(pinch_m);
                if fired {
                    let at = *history.front().unwrap_or(&cursor);
                    mouse.click_at(at.0, at.1);
                    println!("\n[click] at ({:.0}, {:.0})", at.0, at.1);
                } else if !pinch.is_down() {
                    // Freeze while a pinch is held so the click target
                    // does not drift as the fingers close.
                    mouse.move_to(cursor.0, cursor.1);
                }

                if status_at.elapsed().as_secs_f32() >= 1.0 {
                    let fps = frames as f32 / status_at.elapsed().as_secs_f32();
                    print!(
                        "\r{fps:4.1} fps | conf {:.2} | pinch {:4.1} cm | cursor ({:5.0}, {:5.0})   ",
                        hand.confidence,
                        pinch_m * 100.0,
                        cursor.0,
                        cursor.1
                    );
                    let _ = std::io::stdout().flush();
                    frames = 0;
                    status_at = Instant::now();
                }
            }
            None => {
                if hand_visible {
                    println!("\nhand lost — cursor waits");
                }
                hand_visible = false;
                steering.lost();
                pinch.reset();
                history.clear();
                if status_at.elapsed().as_secs_f32() >= 1.0 {
                    let fps = frames as f32 / status_at.elapsed().as_secs_f32();
                    print!("\r{fps:4.1} fps | no hand — hold hand up facing camera   ");
                    let _ = std::io::stdout().flush();
                    frames = 0;
                    status_at = Instant::now();
                }
            }
        }
    }
}
