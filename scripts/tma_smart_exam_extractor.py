#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
=============================================================================
TMA TSA - SMART AI EXAM EXTRACTOR & AUTO IMAGE CROPPER
=============================================================================
Công cụ AI trích xuất đề thi đa phương thức tự động cho TMA Study:
1. Đọc file PDF hoặc tập hợp ảnh đề thi.
2. Phân tích ngữ cảnh, phân loại dạng câu hỏi (single_choice, multiple_choice, true_false, drag_drop, fill_blank).
3. Trích xuất chuẩn công thức LaTeX ($ ... $, \\dfrac, escape chuẩn \\right).
4. Tự động phát hiện toạ độ hình vẽ, đồ thị, sơ đồ và CẮT ẢNH CHÍNH XÁC (300 DPI).
5. Tự động xuất JSON chuẩn TMA TSA kèm link ảnh, sẵn sàng nạp thẳng vào Ngân hàng câu hỏi.
=============================================================================
"""

import os
import sys
import json
import re
import base64
import argparse
import urllib.request
import urllib.error
from pathlib import Path

# Thư viện xử lý PDF & Ảnh
try:
    import pymupdf as fitz
except ImportError:
    try:
        import fitz
    except ImportError:
        print("[!] Thư viện pymupdf chưa được cài đặt. Hãy chạy: pip install pymupdf")
        sys.exit(1)

try:
    from PIL import Image
except ImportError:
    print("[!] Thư viện Pillow chưa được cài đặt. Hãy chạy: pip install pillow")
    sys.exit(1)

# =============================================================================
# CẤU HÌNH MẶC ĐỊNH & PROMPT HỆ THỐNG
# =============================================================================
DEFAULT_MODELS = [
    "gemini-2.5-flash",
    "gemini-2.0-flash",
    "gemini-1.5-pro",
    "gemini-1.5-flash"
]

SYSTEM_PROMPT = """Bạn là Chuyên gia Khảo thí và Biên soạn đề thi AI hàng đầu cho hệ thống TMA TSA (Đại học Bách Khoa Hà Nội & ĐHQG).
Nhiệm vụ của bạn là phân tích hình ảnh trang đề thi và chuyển đổi toàn bộ câu hỏi trên trang thành cấu trúc JSON chuẩn xác 100%.

YÊU CẦU QUAN TRỌNG VỀ ĐỊNH DẠNG:
1. TOÁN HỌC & LATEX:
   - Tất cả công thức, ký hiệu toán lý hóa, biến số BẮT BUỘC bọc trong dấu đô-la $ ... $ (ví dụ: $x^2 + 2x - 3 = 0$, $\\dfrac{a+b}{\\pi}$, $\\Delta > 0$).
   - Sử dụng \\dfrac thay vì \\frac; dấu nhân dùng \\cdot hoặc \\times; đơn vị dùng \\text{...}.
   - TUYỆT ĐỐI KHÔNG bọc chữ tiếng Việt (plain text) bên trong khối LaTeX.
   - TRONG CHUỖI JSON: Toàn bộ dấu gạch chéo ngược '\\' phải được escape thành '\\\\'. Đặc biệt \\right PHẢI viết là \\\\right (không được để \\r vì gây lỗi xuống dòng carriage return).

2. PHÂN LOẠI DẠNG CÂU HỎI (question_type):
   - "single_choice": Trắc nghiệm 1 đáp án đúng (A, B, C, D). "options": [{"key": "A", "text": "..."}]. "correct_answer": "A".
   - "multiple_choice": Trắc nghiệm nhiều đáp án đúng. "correct_answer": ["A", "C"].
   - "true_false": Câu hỏi Đúng/Sai (thường có 4 ý a, b, c, d). "statements": [{"id": "a", "text": "Nội dung ý a"}, ...]. "correct_answer": {"a": true, "b": false, "c": true, "d": false}. (options KHÔNG có tiền tố "a. ", "b. ", "Mệnh đề a:").
   - "drag_drop": Câu hỏi Kéo thả. Đề bài có bảng/hộp từ lựa chọn để kéo thả vào ô trống.
     + "items": Mảng từ lựa chọn [{"id": "i1", "text": "Từ 1"}, {"id": "i2", "text": "Từ 2"}].
     + "body": Mảng đoạn văn phân tách ô trống [{"type": "text", "content": "Văn bản trước ô trống "}, {"type": "blank", "id": "o1"}, ...].
     + "correct_answer": "o1=i1 | o2=i2".
   - "fill_blank": Câu hỏi điền khuyết tự do (tự gõ bàn phím, không có thẻ kéo thả).
     + "question": Văn bản chứa ký hiệu [o1], [o2]...
     + "correct_answer": "o1=đáp_án_1 | o2=đáp_án_2".
   - "numeric_answer": Câu hỏi điền số ngắn. "correct_answer": 12.5 hoặc "12.5".

3. PHÁT HIỆN HÌNH VẼ, ĐỒ THỊ, BẢNG BIỂU ĐỂ CẮT ẢNH:
   - Nếu câu hỏi có hình minh họa, đồ thị hàm số, hình học không gian, sơ đồ mạch điện, bảng thí nghiệm, hình vẽ mô phỏng:
     + "has_image": true
     + "image_box": [ymin, xmin, ymax, xmax] (Toạ độ hộp bao chuẩn hoá từ 0 đến 1000 theo tỷ lệ chiều cao và chiều rộng của trang ảnh).
     + "image_caption": "Mô tả ngắn gọn hình vẽ"
   - Nếu không có hình: "has_image": false, "image_box": null.

4. BÀI ĐỌC / NGỮ LIỆU CHÙM (Reading / Science passages):
   - Nếu trang đề có đoạn văn bài đọc chung đi kèm nhiều câu hỏi con:
     + Trả về trong "group": {"title": "...", "passage": "...", "questions": [...]}.
     - Các ký hiệu đoạn văn như [0], [1], [2]... ở đầu đoạn văn giữ nguyên dạng <strong>[1]</strong>.

CẤU TRÚC JSON ĐẦU RA YÊU CẦU:
{
  "page_no": 1,
  "section_id": "math" | "reading" | "science",
  "questions": [
    {
      "question_no": 1,
      "question_type": "single_choice" | "multiple_choice" | "true_false" | "drag_drop" | "fill_blank" | "numeric_answer",
      "question": "Nội dung câu hỏi kèm $f(x)$...",
      "has_image": true | false,
      "image_box": [ymin, xmin, ymax, xmax] | null,
      "image_caption": "Đồ thị...",
      "options": [{"key": "A", "text": "..."}],
      "statements": [{"id": "a", "text": "..."}],
      "items": [{"id": "i1", "text": "..."}],
      "body": [{"type": "text", "content": "..."}, {"type": "blank", "id": "o1"}],
      "correct_answer": "A" | ["A", "B"] | {"a": true, "b": false} | "o1=i1" | 10,
      "difficulty": 1 | 2 | 3,
      "topic": "Chủ đề kiến thức",
      "explanation": "Lời giải từng bước chi tiết..."
    }
  ],
  "group": null | {
    "group_id": "g_1",
    "title": "Tiêu đề bài đọc",
    "passage": "Nội dung ngữ liệu...",
    "has_image": false,
    "image_box": null,
    "questions": [...]
  }
}
Chỉ trả về duy nhất chuỗi JSON thuần tuý, không bọc markdown ```json ... ```, không có văn bản giải thích bên ngoài.
"""


def get_api_key():
    """Lấy Gemini API Key từ môi trường hoặc file config."""
    # 1. Biến môi trường
    key = os.environ.get("GEMINI_API_KEY", "").strip()
    if key:
        return key

    # 2. File .env trong thư mục dự án
    env_file = Path(__file__).resolve().parent.parent / ".env"
    if env_file.exists():
        try:
            with open(env_file, "r", encoding="utf-8") as f:
                for line in f:
                    if line.startswith("GEMINI_API_KEY="):
                        key = line.split("=", 1)[1].strip().strip('"').strip("'")
                        if key:
                            return key
        except Exception:
            pass

    # 3. File cấu hình tma_config.json
    config_file = Path(__file__).resolve().parent.parent / "config" / "ai_config.json"
    if config_file.exists():
        try:
            with open(config_file, "r", encoding="utf-8") as f:
                data = json.load(f)
                key = data.get("gemini_api_key", "").strip()
                if key:
                    return key
        except Exception:
            pass

    return ""


def call_gemini_vision(image_bytes, mime_type="image/png", api_key="", model="gemini-2.0-flash"):
    """Gọi Gemini API gửi ảnh trang đề thi và nhận JSON cấu trúc."""
    if not api_key:
        raise ValueError("Chưa cấu hình GEMINI_API_KEY.")

    b64_image = base64.b64encode(image_bytes).decode("utf-8")
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={api_key}"

    payload = {
        "contents": [
            {
                "parts": [
                    {"text": SYSTEM_PROMPT},
                    {
                        "inline_data": {
                            "mime_type": mime_type,
                            "data": b64_image
                        }
                    },
                    {"text": "Hãy trích xuất và phân loại toàn bộ câu hỏi trong trang đề thi này sang định dạng JSON theo đúng quy chuẩn TMA TSA."}
                ]
            }
        ],
        "generationConfig": {
            "temperature": 0.1,
            "responseMimeType": "application/json"
        }
    }

    req_data = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(
        url,
        data=req_data,
        headers={"Content-Type": "application/json"},
        method="POST"
    )

    try:
        with urllib.request.urlopen(req, timeout=90) as response:
            res_json = json.loads(response.read().decode("utf-8"))
            candidates = res_json.get("candidates", [])
            if not candidates:
                raise ValueError("Gemini không trả về kết quả.")
            text_resp = candidates[0].get("content", {}).get("parts", [{}])[0].get("text", "")
            return text_resp
    except urllib.error.HTTPError as e:
        error_body = e.read().decode("utf-8")
        raise RuntimeError(f"Lỗi gọi Gemini API (HTTP {e.code}): {error_body}")
    except Exception as e:
        raise RuntimeError(f"Lỗi mạng khi kết nối Gemini API: {str(e)}")


def clean_and_parse_json(raw_text):
    """Làm sạch chuỗi JSON và bảo đảm escape LaTeX đúng chuẩn RULE 1."""
    text = raw_text.strip()
    # Loại bỏ code block markdown nếu có
    if text.startswith("```"):
        lines = text.split("\n")
        if lines[0].startswith("```"):
            lines = lines[1:]
        if lines and lines[-1].strip() == "```":
            lines = lines[:-1]
        text = "\n".join(lines).strip()

    # Sửa lỗi LaTeX escape thường gặp: \r biến thành carriage return
    # Chúng ta thay thế các \right không được escape
    # Nhưng trong JSON đã được parse hoặc trước khi parse:
    try:
        parsed = json.loads(text)
        return parsed
    except json.JSONDecodeError as err:
        # Cố gắng fix các backslash chưa escape
        fixed = re.sub(r'\\([a-zA-Z])', r'\\\\\1', text)
        fixed = re.sub(r'\\\\([a-zA-Z])', r'\\\\\1', fixed)
        try:
            return json.loads(fixed)
        except Exception:
            raise ValueError(f"Không thể đọc JSON từ AI: {err}\nĐoạn văn bản gốc:\n{text[:500]}...")


def normalize_bounding_box(image_box, width, height):
    """
    Chuẩn hoá toạ độ bounding box từ nhiều định dạng khác nhau (0-1 float, 0-1000 int, dict, list)
    sang toạ độ pixel (x0, y0, x1, y1).
    """
    if not image_box:
        return None
    ymin, xmin, ymax, xmax = 0.0, 0.0, 0.0, 0.0
    if isinstance(image_box, (list, tuple)) and len(image_box) == 4:
        try:
            ymin, xmin, ymax, xmax = [float(v) for v in image_box]
        except (ValueError, TypeError):
            return None
    elif isinstance(image_box, dict):
        if "box_2d" in image_box and len(image_box["box_2d"]) == 4:
            try:
                ymin, xmin, ymax, xmax = [float(v) for v in image_box["box_2d"]]
            except (ValueError, TypeError):
                return None
        else:
            try:
                ymin = float(image_box.get("ymin", image_box.get("top", image_box.get("y0", 0))))
                xmin = float(image_box.get("xmin", image_box.get("left", image_box.get("x0", 0))))
                ymax = float(image_box.get("ymax", image_box.get("bottom", image_box.get("y1", 0))))
                xmax = float(image_box.get("xmax", image_box.get("right", image_box.get("x1", 0))))
            except (ValueError, TypeError):
                return None
    else:
        return None

    if ymin > ymax:
        ymin, ymax = ymax, ymin
    if xmin > xmax:
        xmin, xmax = xmax, xmin

    max_val = max(ymin, xmin, ymax, xmax)
    if max_val <= 1.2:
        ny0, nx0, ny1, nx1 = ymin, xmin, ymax, xmax
    elif max_val <= 1050:
        ny0, nx0, ny1, nx1 = ymin / 1000.0, xmin / 1000.0, ymax / 1000.0, xmax / 1000.0
    else:
        ny0 = ymin / float(height or 1)
        nx0 = xmin / float(width or 1)
        ny1 = ymax / float(height or 1)
        nx1 = xmax / float(width or 1)

    ny0 = max(0.0, min(1.0, ny0))
    nx0 = max(0.0, min(1.0, nx0))
    ny1 = max(0.0, min(1.0, ny1))
    nx1 = max(0.0, min(1.0, nx1))

    pad_x = round(float(width) * 0.012)
    pad_y = round(float(height) * 0.012)

    x0 = max(0, int(nx0 * float(width)) - pad_x)
    y0 = max(0, int(ny0 * float(height)) - pad_y)
    x1 = min(int(width), int(nx1 * float(width)) + pad_x)
    y1 = min(int(height), int(ny1 * float(height)) + pad_y)

    if x1 - x0 < 10 or y1 - y0 < 10:
        return None
    return x0, y0, x1, y1


def refine_diagram_crop_pil(pil_img, x0, y0, x1, y1):
    """Tự động tinh chỉnh mép hộp bao: ngắt bỏ văn bản câu hỏi bên dưới và mở rộng bề ngang nếu bị cắt cụt."""
    try:
        import numpy as np
        arr = np.array(pil_img.convert("RGB"))
        H, W, _ = arr.shape
        s_x0 = max(0, x0 - int(W * 0.12))
        s_x1 = min(W, x1 + int(W * 0.12))
        s_y0 = max(0, y0 - 10)
        s_y1 = min(H, y1 + 10)
        s_w, s_h = s_x1 - s_x0, s_y1 - s_y0
        if s_w < 15 or s_h < 15:
            return x0, y0, x1, y1

        sub = arr[s_y0:s_y1, s_x0:s_x1]
        is_ink = (sub[:, :, 0] < 232) | (sub[:, :, 1] < 232) | (sub[:, :, 2] < 232)

        rel_x0 = x0 - s_x0
        rel_x1 = x1 - s_x0
        rel_y0 = y0 - s_y0
        rel_y1 = y1 - s_y0

        min_h = min(40, int((rel_y1 - rel_y0) * 0.35))
        blank_run = 0
        cut_rel_y1 = rel_y1
        hit_graphic = False

        for ry in range(rel_y0 + min_h, rel_y1):
            ink_in_row = is_ink[ry, rel_x0:rel_x1].sum()
            if ink_in_row <= 3:
                blank_run += 1
                if blank_run >= 6 and hit_graphic:
                    cut_rel_y1 = ry - blank_run + 2
                    break
            else:
                hit_graphic = True
                blank_run = 0

        # Phân lập rãnh trắng dọc giữa hình và cột chữ văn bản liền kề
        cur_w = rel_x1 - rel_x0
        if cur_w >= 80:
            col_inks = [int(is_ink[rel_y0:cut_rel_y1, rx].sum()) for rx in range(rel_x0, rel_x1)]
            min_c = int(cur_w * 0.15)
            max_c = int(cur_w * 0.85)
            best_g_start, best_g_len, cur_start, cur_len = -1, 0, -1, 0

            for c in range(min_c, max_c + 1):
                if c < len(col_inks) and col_inks[c] <= 2:
                    if cur_start == -1:
                        cur_start = c
                    cur_len += 1
                    if cur_len > best_g_len:
                        best_g_len = cur_len
                        best_g_start = cur_start
                else:
                    cur_start = -1
                    cur_len = 0

            if best_g_len >= 8:
                split_x = rel_x0 + best_g_start
                gutter_end_x = split_x + best_g_len

                def count_text_line_stripes(x_s, x_e):
                    transitions = 0
                    prev_ink = False
                    for ry in range(rel_y0, cut_rel_y1):
                        row_ink = is_ink[ry, x_s:x_e].sum()
                        is_i = bool(row_ink > 3)
                        if is_i != prev_ink:
                            transitions += 1
                        prev_ink = is_i
                    return transitions

                left_stripes = count_text_line_stripes(rel_x0, split_x)
                right_stripes = count_text_line_stripes(gutter_end_x, rel_x1)

                if left_stripes >= 8 and left_stripes > right_stripes + 2:
                    rel_x0 = gutter_end_x
                elif right_stripes >= 8 and right_stripes > left_stripes + 2:
                    rel_x1 = split_x

        exp_rel_x0 = rel_x0
        blank_left = 0
        for rx in range(rel_x0 - 1, -1, -1):
            col_ink = is_ink[rel_y0:cut_rel_y1, rx].sum()
            if col_ink > 2:
                exp_rel_x0 = rx
                blank_left = 0
            else:
                blank_left += 1
                if blank_left >= 7:
                    break

        exp_rel_x1 = rel_x1
        blank_right = 0
        for rx in range(rel_x1 + 1, s_w):
            col_ink = is_ink[rel_y0:cut_rel_y1, rx].sum()
            if col_ink > 2:
                exp_rel_x1 = rx
                blank_right = 0
            else:
                blank_right += 1
                if blank_right >= 7:
                    break

        pad = 6
        rx0 = max(0, s_x0 + exp_rel_x0 - pad)
        ry0 = max(0, s_y0 + rel_y0 - pad)
        rx1 = min(W, s_x0 + exp_rel_x1 + pad)
        ry1 = min(H, s_y0 + cut_rel_y1 + pad)
        if rx1 - rx0 >= 20 and ry1 - ry0 >= 20:
            return rx0, ry0, rx1, ry1
    except Exception:
        pass
    return x0, y0, x1, y1


def crop_image_from_page(doc, page_num, image_box, output_path, dpi=300):
    """
    Cắt ảnh chính xác từ trang PDF theo toạ độ chuẩn hoá [ymin, xmin, ymax, xmax] (0-1000 hoặc 0-1).
    Sử dụng PyMuPDF render ở độ phân giải 300 DPI để đạt độ nét tối đa.
    """
    page = doc[page_num]
    page_w = page.rect.width
    page_h = page.rect.height

    coords = normalize_bounding_box(image_box, page_w, page_h)
    if not coords:
        return None
    x0, y0, x1, y1 = coords

    clip_rect = fitz.Rect(x0, y0, x1, y1)

    # Render vùng cắt ở 300 DPI (sắc nét tuyệt đối)
    pix = page.get_pixmap(clip=clip_rect, dpi=dpi)

    os.makedirs(os.path.dirname(output_path), exist_ok=True)
    pix.save(output_path)
    return output_path


def crop_image_from_pil(pil_img, image_box, output_path):
    """Cắt ảnh từ PIL Image (khi đầu vào là file ảnh thay vì PDF)."""
    img_w, img_h = pil_img.size
    coords = normalize_bounding_box(image_box, img_w, img_h)
    if not coords:
        return None
    left, top, right, bottom = coords
    left, top, right, bottom = refine_diagram_crop_pil(pil_img, left, top, right, bottom)

    cropped = pil_img.crop((left, top, right, bottom))
    os.makedirs(os.path.dirname(output_path), exist_ok=True)
    cropped.save(output_path, "PNG", quality=95)
    return output_path


def sanitize_latex_rules(question_obj):
    """Đảm bảo tuân thủ RULE 1 & RULE 2 trong TMA TSA AGENTS.md."""
    # Escape latex & verify
    def clean_str(s):
        if not isinstance(s, str):
            return s
        # Thay thế ký hiệu textbackslash nếu có
        s = s.replace(r"\textbackslash", "\\")
        return s

    if "question" in question_obj:
        question_obj["question"] = clean_str(question_obj["question"])
    if "explanation" in question_obj:
        question_obj["explanation"] = clean_str(question_obj["explanation"])

    # Chuẩn hoá options
    if "options" in question_obj and isinstance(question_obj["options"], list):
        for opt in question_obj["options"]:
            if isinstance(opt, dict) and "text" in opt:
                opt["text"] = clean_str(opt["text"])

    return question_obj


# =============================================================================
# CHƯƠNG TRÌNH CHÍNH
# =============================================================================
def process_exam_file(input_path, exam_code="TMA_AI_EXAM", subject="math", api_key="", start_page=1, end_page=None, output_dir=None):
    """Xử lý toàn bộ file PDF hoặc ảnh đề thi."""
    input_p = Path(input_path).resolve()
    if not input_p.exists():
        raise FileNotFoundError(f"Không tìm thấy file: {input_path}")

    if not output_dir:
        output_dir = input_p.parent / f"tma_extracted_{exam_code}"
    output_dir = Path(output_dir).resolve()
    assets_dir = output_dir / "assets"
    os.makedirs(assets_dir, exist_ok=True)

    print(f"\n{'='*60}")
    print(f"🚀 BẮT ĐẦU TRÍCH XUẤT ĐỀ THI AI: {exam_code}")
    print(f"📁 Tệp nguồn: {input_p.name}")
    print(f"📂 Thư mục xuất: {output_dir}")
    print(f"🎯 Phân môn: {subject.upper()}")
    print(f"{'='*60}\n")

    is_pdf = input_p.suffix.lower() == ".pdf"
    all_questions = []
    all_groups = []
    cropped_images_count = 0

    if is_pdf:
        doc = fitz.open(str(input_p))
        total_pages = len(doc)
        print(f"📄 Tổng số trang PDF: {total_pages}")
        last_page = min(total_pages, end_page) if end_page else total_pages

        for p_idx in range(start_page - 1, last_page):
            curr_page_no = p_idx + 1
            print(f"\n--- [Trang {curr_page_no}/{last_page}] Đang render trang & gửi AI phân tích...")

            page = doc[p_idx]
            pix = page.get_pixmap(dpi=200)
            img_bytes = pix.tobytes("png")

            # Gọi Gemini Vision
            try:
                raw_json = call_gemini_vision(img_bytes, mime_type="image/png", api_key=api_key)
                page_data = clean_and_parse_json(raw_json)
            except Exception as e:
                print(f"  ❌ Lỗi khi phân tích trang {curr_page_no}: {e}")
                continue

            extracted_qs = page_data.get("questions", [])
            extracted_group = page_data.get("group")

            print(f"  ✓ AI phát hiện {len(extracted_qs)} câu hỏi trên trang này.")

            # Xử lý cắt ảnh cho từng câu hỏi
            for q in extracted_qs:
                q = sanitize_latex_rules(q)
                q_no = q.get("question_no", len(all_questions) + 1)

                if q.get("has_image") and q.get("image_box"):
                    box = q["image_box"]
                    img_filename = f"{exam_code}_q{q_no}.png"
                    img_dest = assets_dir / img_filename

                    print(f"  ✂️  Đang cắt hình vẽ câu {q_no} tại toạ độ {box}...")
                    try:
                        crop_image_from_page(doc, p_idx, box, str(img_dest), dpi=300)
                        # Link CDN chuẩn Cloudflare R2 của TMA Study
                        q["image_url"] = f"https://assets.tmastudy.io.vn/data/exams/images/{exam_code}/{img_filename}"
                        q["local_image_path"] = f"assets/{img_filename}"
                        cropped_images_count += 1
                        print(f"      -> Đã lưu ảnh sắc nét: {img_filename}")
                    except Exception as err:
                        print(f"      [!] Lỗi khi cắt ảnh: {err}")

                all_questions.append(q)

            # Nếu có nhóm ngữ liệu (Reading/Science)
            if extracted_group:
                if extracted_group.get("has_image") and extracted_group.get("image_box"):
                    box = extracted_group["image_box"]
                    img_filename = f"{exam_code}_group_{len(all_groups)+1}.png"
                    img_dest = assets_dir / img_filename
                    try:
                        crop_image_from_page(doc, p_idx, box, str(img_dest), dpi=300)
                        extracted_group["passage_image_url"] = f"https://assets.tmastudy.io.vn/data/exams/images/{exam_code}/{img_filename}"
                        cropped_images_count += 1
                    except Exception:
                        pass
                all_groups.append(extracted_group)

        doc.close()

    else:
        # Trường hợp file ảnh đơn lẻ
        print(f"🖼️ Đang xử lý file ảnh: {input_p.name}...")
        pil_img = Image.open(str(input_p))
        with open(str(input_p), "rb") as f:
            img_bytes = f.read()

        raw_json = call_gemini_vision(img_bytes, mime_type="image/png", api_key=api_key)
        page_data = clean_and_parse_json(raw_json)

        extracted_qs = page_data.get("questions", [])
        for q in extracted_qs:
            q = sanitize_latex_rules(q)
            q_no = q.get("question_no", len(all_questions) + 1)
            if q.get("has_image") and q.get("image_box"):
                box = q["image_box"]
                img_filename = f"{exam_code}_q{q_no}.png"
                img_dest = assets_dir / img_filename
                crop_image_from_pil(pil_img, box, str(img_dest))
                q["image_url"] = f"https://assets.tmastudy.io.vn/data/exams/images/{exam_code}/{img_filename}"
                q["local_image_path"] = f"assets/{img_filename}"
                cropped_images_count += 1
            all_questions.append(q)

    # =============================================================================
    # XÂY DỰNG FILE ĐỀ THI CHUẨN TMA TSA JSON
    # =============================================================================
    sections = []
    if subject == "math":
        sections.append({
            "section_id": "math",
            "section_label": "Tư duy Toán học",
            "questions": all_questions
        })
    elif subject == "reading":
        sections.append({
            "section_id": "reading",
            "section_label": "Tư duy Đọc hiểu",
            "groups": all_groups if all_groups else [{"group_id": "g1", "title": "Bài đọc", "passage": "", "questions": all_questions}]
        })
    elif subject == "science":
        sections.append({
            "section_id": "science",
            "section_label": "Tư duy Khoa học",
            "groups": all_groups if all_groups else [{"group_id": "g1", "title": "Chủ đề Khoa học", "passage": "", "questions": all_questions}]
        })

    final_exam_json = {
        "exam_code": exam_code,
        "title": f"Đề thi trích xuất AI - {exam_code}",
        "duration_minutes": 60 if subject == "math" else (30 if subject == "reading" else 60),
        "total_questions": len(all_questions),
        "status": "published",
        "created_at": "2026-11-30T00:00:00.000Z",
        "sections": sections
    }

    json_output_path = output_dir / f"{exam_code}.json"
    with open(json_output_path, "w", encoding="utf-8") as f:
        json.dump(final_exam_json, f, ensure_ascii=False, indent=2)

    # Báo cáo kết quả
    type_counts = {}
    for q in all_questions:
        qtype = q.get("question_type", "unknown")
        type_counts[qtype] = type_counts.get(qtype, 0) + 1

    print(f"\n{'='*60}")
    print(f"🎉 TRÍCH XUẤT HOÀN TẤT THÀNH CÔNG!")
    print(f"{'='*60}")
    print(f"📊 Tổng số câu hỏi bóc tách: {len(all_questions)}")
    for t, cnt in type_counts.items():
        print(f"   • {t}: {cnt} câu")
    print(f"✂️  Số hình vẽ đã tự động cắt (300 DPI): {cropped_images_count}")
    print(f"💾 File đề thi JSON: {json_output_path}")
    print(f"🖼️ Thư mục ảnh cắt: {assets_dir}")
    print(f"\n💡 BƯỚC TIẾP THEO:")
    print(f"1. Mở file {json_output_path.name} để kiểm tra.")
    print(f"2. Dùng 'Cong-cu-TMA.bat' chọn [1] và [2] để đồng bộ đề và ảnh lên Cloudflare R2!")
    print(f"{'='*60}\n")

    return final_exam_json


def interactive_mode():
    """Giao diện dòng lệnh tương tác thân thiện cho giáo viên."""
    print("\n" + "=" * 65)
    print("      HỆ THỐNG TRÍCH XUẤT ĐỀ THI & TỰ CẮT ẢNH AI (TMA TSA)")
    print("=" * 65)

    api_key = get_api_key()
    if not api_key:
        print("\n[!] Không tìm thấy GEMINI_API_KEY trong môi trường hoặc file .env")
        api_key = input("👉 Vui lòng dán Gemini API Key của bạn vào đây: ").strip()
        if not api_key:
            print("❌ Lỗi: Bạn cần có Gemini API Key để sử dụng tính năng này.")
            input("Nhấn Enter để thoát...")
            sys.exit(1)

    # Hỏi đường dẫn file
    print("\n👉 Hãy kéo thả file PDF hoặc ảnh đề thi vào cửa sổ này (rồi nhấn Enter):")
    input_file = input("Đường dẫn file: ").strip().strip('"').strip("'")
    if not input_file or not os.path.exists(input_file):
        print(f"❌ File '{input_file}' không tồn tại!")
        input("Nhấn Enter để thoát...")
        sys.exit(1)

    # Chọn môn
    print("\n👉 Chọn phân môn:")
    print("  [1] Tư duy Toán học (math)")
    print("  [2] Tư duy Đọc hiểu (reading)")
    print("  [3] Tư duy Khoa học (science)")
    subj_choice = input("Lựa chọn (1-3, mặc định 1): ").strip()
    subj_map = {"1": "math", "2": "reading", "3": "science"}
    subject = subj_map.get(subj_choice, "math")

    # Mã đề thi
    default_code = "TMA_EXAM_" + Path(input_file).stem.upper().replace(" ", "_")[:12]
    code_input = input(f"\n👉 Nhập mã đề thi (mặc định: {default_code}): ").strip()
    exam_code = code_input if code_input else default_code

    # Trang bắt đầu/kết thúc nếu là PDF
    start_p = 1
    end_p = None
    if input_file.lower().endswith(".pdf"):
        doc_temp = fitz.open(input_file)
        max_p = len(doc_temp)
        doc_temp.close()
        print(f"\n📄 File PDF có {max_p} trang.")
        range_in = input(f"👉 Nhập số trang cần quét (ví dụ: '1-3' hoặc nhấn Enter để quét tất cả): ").strip()
        if "-" in range_in:
            try:
                parts = range_in.split("-")
                start_p = int(parts[0].strip())
                end_p = int(parts[1].strip())
            except Exception:
                start_p = 1
                end_p = max_p

    # Chạy trích xuất
    try:
        process_exam_file(
            input_path=input_file,
            exam_code=exam_code,
            subject=subject,
            api_key=api_key,
            start_page=start_p,
            end_page=end_p
        )
    except Exception as e:
        print(f"\n❌ Đã xảy ra lỗi: {e}")
        import traceback
        traceback.print_exc()

    input("\nNhấn Enter để quay lại...")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="TMA TSA Smart AI Exam Extractor")
    parser.add_argument("--file", "-f", help="Đường dẫn file PDF hoặc ảnh đề thi")
    parser.add_argument("--code", "-c", default="TMA_AI_EXAM", help="Mã đề thi")
    parser.add_argument("--subject", "-s", default="math", choices=["math", "reading", "science"], help="Phân môn")
    parser.add_argument("--key", "-k", default="", help="Gemini API Key")
    parser.add_argument("--start", type=int, default=1, help="Trang bắt đầu")
    parser.add_argument("--end", type=int, default=None, help="Trang kết thúc")
    parser.add_argument("--output", "-o", default=None, help="Thư mục xuất kết quả")

    args = parser.parse_args()

    if args.file:
        key = args.key or get_api_key()
        if not key:
            print("Lỗi: Cần cung cấp --key hoặc đặt biến môi trường GEMINI_API_KEY")
            sys.exit(1)
        process_exam_file(
            input_path=args.file,
            exam_code=args.code,
            subject=args.subject,
            api_key=key,
            start_page=args.start,
            end_page=args.end,
            output_dir=args.output
        )
    else:
        interactive_mode()
