//! 极简 ZIP 写入器（stored，无压缩），避免引入额外依赖。
//! 只支持我们自己的迁移包：文件名 UTF-8、条目为普通文件。

use std::fs::File;
use std::io::{BufWriter, Write};
use std::path::Path;

pub const LOCAL_SIG: u32 = 0x0403_4b50;
pub const CENTRAL_SIG: u32 = 0x0201_4b50;
pub const EOCD_SIG: u32 = 0x0605_4b50;

fn crc32(data: &[u8]) -> u32 {
    let mut crc = 0xffff_ffffu32;
    for byte in data {
        crc ^= *byte as u32;
        for _ in 0..8 {
            let mask = (crc & 1).wrapping_neg();
            crc = (crc >> 1) ^ (0xedb8_8320 & mask);
        }
    }
    !crc
}

fn dos_time() -> (u16, u16) {
    // 固定时间戳，保证同一内容生成相同字节，便于校验与去重
    (0, (1 << 5) | 1) // 1980-01-01 00:00:00
}

pub struct Entry<'a> {
    pub name: &'a str,
    pub data: &'a [u8],
}

/// 写出 ZIP 文件；返回写入字节数。
pub fn write_zip(path: &Path, entries: &[Entry<'_>]) -> Result<u64, String> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| format!("创建目录失败：{e}"))?;
    }
    let file = File::create(path).map_err(|e| format!("创建 ZIP 失败：{e}"))?;
    let mut out = BufWriter::new(file);
    let (time, date) = dos_time();
    let mut central: Vec<(String, u32, u32, u32)> = Vec::new();
    let mut offset = 0u32;
    let mut written = 0u64;

    for entry in entries {
        let name = entry.name.as_bytes();
        if name.len() > u16::MAX as usize {
            return Err("ZIP 条目名称过长".to_string());
        }
        let crc = crc32(entry.data);
        let size = entry.data.len() as u32;
        let mut header = Vec::with_capacity(30);
        header.extend_from_slice(&LOCAL_SIG.to_le_bytes());
        header.extend_from_slice(&20u16.to_le_bytes());
        header.extend_from_slice(&0u16.to_le_bytes());
        header.extend_from_slice(&0u16.to_le_bytes());
        header.extend_from_slice(&time.to_le_bytes());
        header.extend_from_slice(&date.to_le_bytes());
        header.extend_from_slice(&crc.to_le_bytes());
        header.extend_from_slice(&size.to_le_bytes());
        header.extend_from_slice(&size.to_le_bytes());
        header.extend_from_slice(&(name.len() as u16).to_le_bytes());
        header.extend_from_slice(&0u16.to_le_bytes());
        out.write_all(&header).map_err(|e| e.to_string())?;
        out.write_all(name).map_err(|e| e.to_string())?;
        out.write_all(entry.data).map_err(|e| e.to_string())?;
        central.push((entry.name.to_string(), crc, size, offset));
        offset = offset
            .checked_add(header.len() as u32 + name.len() as u32 + size)
            .ok_or_else(|| "ZIP 超过 4GB".to_string())?;
        written += header.len() as u64 + name.len() as u64 + size as u64;
    }

    let central_offset = offset;
    for (name, crc, size, local_offset) in &central {
        let name_bytes = name.as_bytes();
        let mut header = Vec::with_capacity(46);
        header.extend_from_slice(&CENTRAL_SIG.to_le_bytes());
        header.extend_from_slice(&20u16.to_le_bytes());
        header.extend_from_slice(&20u16.to_le_bytes());
        header.extend_from_slice(&0u16.to_le_bytes());
        header.extend_from_slice(&0u16.to_le_bytes());
        header.extend_from_slice(&time.to_le_bytes());
        header.extend_from_slice(&date.to_le_bytes());
        header.extend_from_slice(&crc.to_le_bytes());
        header.extend_from_slice(&size.to_le_bytes());
        header.extend_from_slice(&size.to_le_bytes());
        header.extend_from_slice(&(name_bytes.len() as u16).to_le_bytes());
        header.extend_from_slice(&0u16.to_le_bytes());
        header.extend_from_slice(&0u16.to_le_bytes());
        header.extend_from_slice(&0u16.to_le_bytes());
        header.extend_from_slice(&0u16.to_le_bytes());
        header.extend_from_slice(&0u32.to_le_bytes());
        header.extend_from_slice(&local_offset.to_le_bytes());
        out.write_all(&header).map_err(|e| e.to_string())?;
        out.write_all(name_bytes).map_err(|e| e.to_string())?;
        written += header.len() as u64 + name_bytes.len() as u64;
        offset = offset
            .checked_add(header.len() as u32 + name_bytes.len() as u32)
            .ok_or_else(|| "ZIP 超过 4GB".to_string())?;
    }

    let central_size = offset - central_offset;
    let mut eocd = Vec::with_capacity(22);
    eocd.extend_from_slice(&EOCD_SIG.to_le_bytes());
    eocd.extend_from_slice(&0u16.to_le_bytes());
    eocd.extend_from_slice(&0u16.to_le_bytes());
    eocd.extend_from_slice(&(central.len() as u16).to_le_bytes());
    eocd.extend_from_slice(&(central.len() as u16).to_le_bytes());
    eocd.extend_from_slice(&central_size.to_le_bytes());
    eocd.extend_from_slice(&central_offset.to_le_bytes());
    eocd.extend_from_slice(&0u16.to_le_bytes());
    out.write_all(&eocd).map_err(|e| e.to_string())?;
    written += eocd.len() as u64;
    out.flush().map_err(|e| e.to_string())?;
    Ok(written)
}

/// 测试与校验用：读取中央目录中的条目名。
pub fn entry_names(bytes: &[u8]) -> Result<Vec<String>, String> {
    let mut pos = bytes.len().checked_sub(22).ok_or_else(|| "ZIP 太短".to_string())?;
    while pos > 0 && bytes[pos..].len() >= 4 && bytes[pos..pos + 4] != EOCD_SIG.to_le_bytes() {
        pos -= 1;
    }
    if bytes[pos..pos + 4] != EOCD_SIG.to_le_bytes() {
        return Err("缺少 ZIP 结束记录".to_string());
    }
    let count = u16::from_le_bytes([bytes[pos + 10], bytes[pos + 11]]) as usize;
    let mut offset = u32::from_le_bytes([
        bytes[pos + 16],
        bytes[pos + 17],
        bytes[pos + 18],
        bytes[pos + 19],
    ]) as usize;
    let mut names = Vec::with_capacity(count);
    for _ in 0..count {
        if bytes.get(offset..offset + 4) != Some(&CENTRAL_SIG.to_le_bytes()) {
            return Err("ZIP 中央目录损坏".to_string());
        }
        let name_len = u16::from_le_bytes([bytes[offset + 28], bytes[offset + 29]]) as usize;
        let extra_len = u16::from_le_bytes([bytes[offset + 30], bytes[offset + 31]]) as usize;
        let comment_len = u16::from_le_bytes([bytes[offset + 32], bytes[offset + 33]]) as usize;
        let start = offset + 46;
        let end = start + name_len;
        let name = std::str::from_utf8(&bytes[start..end])
            .map_err(|_| "ZIP 条目名不是 UTF-8".to_string())?
            .to_string();
        names.push(name);
        offset = end + extra_len + comment_len;
    }
    Ok(names)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn writes_and_reads_entries() {
        let dir = std::env::temp_dir().join(format!("zipw_test_{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("out.zip");
        let written = write_zip(
            &path,
            &[
                Entry { name: "manifest.json", data: b"{\"v\":1}" },
                Entry { name: "data/websites.json", data: b"[]" },
            ],
        )
        .unwrap();
        let bytes = std::fs::read(&path).unwrap();
        assert_eq!(written, bytes.len() as u64);
        assert_eq!(&bytes[0..4], &LOCAL_SIG.to_le_bytes());
        assert_eq!(
            entry_names(&bytes).unwrap(),
            vec!["manifest.json".to_string(), "data/websites.json".to_string()]
        );
        assert!(String::from_utf8_lossy(&bytes).contains("{\"v\":1}"));
        let _ = std::fs::remove_dir_all(&dir);
    }
}