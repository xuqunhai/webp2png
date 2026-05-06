use base64::{engine::general_purpose::STANDARD, Engine};
use image::codecs::jpeg::JpegEncoder;
use image::codecs::png::{CompressionType, FilterType, PngEncoder};
use image::codecs::webp::WebPEncoder;
use image::{DynamicImage, ExtendedColorType, ImageEncoder};
use serde::Serialize;
use std::io::{Cursor, Write};
use std::path::Path;
use zip::write::SimpleFileOptions;
use zip::ZipWriter;

#[derive(Serialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum ConvertOutput {
  Single {
    filename: String,
    data_b64: String,
  },
  Zip {
    filename: String,
    data_b64: String,
  },
}

fn normalize_format(s: &str) -> String {
  match s.to_lowercase().as_str() {
    "jpg" | "jpeg" => "jpeg".into(),
    "webp" => "webp".into(),
    _ => "png".into(),
  }
}

fn out_base(path: &str) -> String {
  Path::new(path)
    .file_stem()
    .and_then(|x| x.to_str())
    .unwrap_or("image")
    .to_string()
}

fn ext(fmt: &str) -> &'static str {
  match fmt {
    "jpeg" => ".jpg",
    "webp" => ".webp",
    _ => ".png",
  }
}

fn out_filename(src: &str, fmt: &str) -> String {
  format!("{}{}", out_base(src), ext(fmt))
}

fn compression_type(q: u8) -> CompressionType {
  let level = ((9.0 - (q as f32 / 100.0) * 9.0).round() as u8).min(9);
  match level {
    0..=2 => CompressionType::Fast,
    3..=5 => CompressionType::Default,
    _ => CompressionType::Best,
  }
}

fn encode_image(img: &DynamicImage, fmt: &str, quality: u8) -> Result<Vec<u8>, String> {
  let mut buf = Vec::new();
  match fmt {
    "jpeg" => {
      let mut enc = JpegEncoder::new_with_quality(&mut buf, quality);
      let rgb = img.to_rgb8();
      enc
        .write_image(rgb.as_raw(), rgb.width(), rgb.height(), ExtendedColorType::Rgb8)
        .map_err(|e| e.to_string())?;
    }
    "webp" => {
      let mut enc = WebPEncoder::new_lossless(&mut buf);
      let rgba = img.to_rgba8();
      enc
        .write_image(
          rgba.as_raw(),
          rgba.width(),
          rgba.height(),
          ExtendedColorType::Rgba8,
        )
        .map_err(|e| e.to_string())?;
    }
    _ => {
      let comp = compression_type(quality);
      let mut enc = PngEncoder::new_with_quality(&mut buf, comp, FilterType::Adaptive);
      let rgba = img.to_rgba8();
      enc
        .write_image(
          rgba.as_raw(),
          rgba.width(),
          rgba.height(),
          ExtendedColorType::Rgba8,
        )
        .map_err(|e| e.to_string())?;
    }
  }
  Ok(buf)
}

fn convert_one_path(path: &str, fmt: &str, quality: u8) -> Result<Vec<u8>, String> {
  let img = image::open(path).map_err(|e| e.to_string())?;
  encode_image(&img, fmt, quality)
}

#[tauri::command]
pub fn convert_paths(paths: Vec<String>, format: String, quality: u8) -> Result<ConvertOutput, String> {
  if paths.is_empty() {
    return Err("未选择文件".into());
  }
  for p in &paths {
    if !p.to_lowercase().ends_with(".webp") {
      return Err(format!("仅支持 WebP：{p}"));
    }
  }
  let q = quality.clamp(1, 100);
  let fmt = normalize_format(&format);

  if paths.len() == 1 {
    let p = &paths[0];
    let data = convert_one_path(p, &fmt, q)?;
    let filename = out_filename(p, &fmt);
    return Ok(ConvertOutput::Single {
      filename,
      data_b64: STANDARD.encode(data),
    });
  }

  let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
  let opts = SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);
  for p in &paths {
    let data = convert_one_path(p, &fmt, q)?;
    let name = out_filename(p, &fmt);
    zip.start_file(name, opts).map_err(|e| e.to_string())?;
    zip.write_all(&data).map_err(|e| e.to_string())?;
  }
  let cursor = zip.finish().map_err(|e| e.to_string())?;
  let zip_bytes = cursor.into_inner();

  Ok(ConvertOutput::Zip {
    filename: "converted.zip".into(),
    data_b64: STANDARD.encode(zip_bytes),
  })
}
