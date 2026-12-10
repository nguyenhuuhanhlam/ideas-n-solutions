//! Camera capture. Windows: nokhwa over Media Foundation. Other platforms
//! get a stub so the tracking logic still builds and tests there; the
//! prototype itself targets Windows.

use crate::hand::Result;
use image::RgbImage;

#[cfg(windows)]
pub struct Webcam {
    camera: nokhwa::Camera,
}

#[cfg(windows)]
impl Webcam {
    pub fn open(index: u32) -> Result<Webcam> {
        use nokhwa::pixel_format::RgbFormat;
        use nokhwa::utils::{
            CameraFormat, CameraIndex, FrameFormat, RequestedFormat, RequestedFormatType,
        };

        // Best supported mode near 1280x720: exact resolution first, then
        // highest frame rate, then uncompressed over MJPEG. (Enumeration
        // dance adapted from pinchflick-rs, MIT: RequestedFormatType::Closest
        // alone can resolve a driver's 1 FPS entry and cap delivery ~15 fps.)
        fn best_format(fmts: &[CameraFormat]) -> Option<CameraFormat> {
            fmts.iter().copied().min_by_key(|f| {
                let res = f.resolution();
                let tier: u8 = if res.x() == 1280 && res.y() == 720 {
                    0
                } else {
                    1
                };
                let rank: u8 = match f.format() {
                    FrameFormat::NV12 | FrameFormat::YUYV => 3,
                    FrameFormat::MJPEG => 2,
                    _ => 0,
                };
                (
                    tier,
                    std::cmp::Reverse(f.frame_rate()),
                    std::cmp::Reverse(rank),
                )
            })
        }

        let wanted =
            RequestedFormat::new::<RgbFormat>(RequestedFormatType::AbsoluteHighestFrameRate);
        let mut camera = nokhwa::Camera::new(CameraIndex::Index(index), wanted).map_err(|e| {
            format!(
                "could not open camera {index}: {e}\n\
                 Close other apps using the webcam, check Windows Settings > \
                 Privacy & security > Camera, or try --camera 1."
            )
        })?;
        if let Ok(fmts) = camera.compatible_camera_formats() {
            if let Some(fmt) = best_format(&fmts) {
                let req = RequestedFormat::new::<RgbFormat>(RequestedFormatType::Exact(fmt));
                if let Err(e) = camera.set_camera_requset(req) {
                    eprintln!("[camera] could not switch to {fmt}: {e} (staying on current mode)");
                }
            }
        }
        camera.open_stream()?;
        println!("[camera] {}", camera.camera_format());
        Ok(Webcam { camera })
    }

    pub fn grab(&mut self) -> Result<RgbImage> {
        use nokhwa::pixel_format::RgbFormat;
        let buffer = self.camera.frame()?;
        Ok(buffer.decode_image::<RgbFormat>()?)
    }
}

#[cfg(not(windows))]
pub struct Webcam;

#[cfg(not(windows))]
impl Webcam {
    pub fn open(_index: u32) -> Result<Webcam> {
        Err("hand-cursor prototype targets Windows (camera via Media Foundation)".into())
    }

    pub fn grab(&mut self) -> Result<RgbImage> {
        Err("no camera on this platform".into())
    }
}
