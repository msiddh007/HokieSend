import struct
from typing import Callable, Optional

# Reads a video's length from its MP4/MOV header without downloading the whole file.
# Both formats store the length in the "mvhd" box inside the "moov" box. Phones put "moov"
# either before or after the video data, so we hop from box header to box header until we find it.

MAX_TOP_LEVEL_BOXES = 64
MOOV_READ_BYTES = 64 * 1024  # mvhd is near the start of moov; no need to read all of it


def _box_header(data: bytes, offset: int, available: int):
    """Returns (box_size, box_type, header_length) or None if the header doesn't fit."""
    if available - offset < 8:
        return None
    size, box_type = struct.unpack_from(">I4s", data, offset)
    header_length = 8
    if size == 1:  # 64-bit size follows the type
        if available - offset < 16:
            return None
        size = struct.unpack_from(">Q", data, offset + 8)[0]
        header_length = 16
    return size, box_type, header_length


def _mvhd_seconds(moov: bytes) -> Optional[float]:
    offset = 0
    while offset < len(moov):
        header = _box_header(moov, offset, len(moov))
        if header is None:
            return None
        size, box_type, header_length = header
        if box_type == b"mvhd":
            body = offset + header_length
            if body + 4 > len(moov):
                return None
            version = moov[body]
            try:
                if version == 1:  # 64-bit times
                    timescale, duration = struct.unpack_from(">IQ", moov, body + 4 + 16)
                else:
                    timescale, duration = struct.unpack_from(">II", moov, body + 4 + 8)
            except struct.error:
                return None
            return duration / timescale if timescale else None
        if size < header_length:
            return None
        offset += size
    return None


def mp4_duration_seconds(read: Callable[[int, int], bytes], file_size: int) -> Optional[float]:
    """
    Length of an MP4/MOV file in seconds, or None if it can't be read.
    read(start, length) must return up to `length` bytes starting at `start`.
    """
    offset = 0
    for _ in range(MAX_TOP_LEVEL_BOXES):
        if offset + 8 > file_size:
            return None
        chunk = read(offset, 16)
        header = _box_header(chunk, 0, len(chunk))
        if header is None:
            return None
        size, box_type, header_length = header
        if size == 0:  # box runs to the end of the file
            size = file_size - offset
        if size < header_length:
            return None
        if box_type == b"moov":
            length = min(size - header_length, MOOV_READ_BYTES, file_size - offset - header_length)
            return _mvhd_seconds(read(offset + header_length, length))
        offset += size
    return None
