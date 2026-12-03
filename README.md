# Tìm đường theo thời gian với hồi quy tuyến tính và TD-A*

Bài tập lớn học phần Trí tuệ nhân tạo (IT6094), nhóm 01, Đại học Công nghiệp Hà Nội.

## Chạy demo

Dùng Python 3.12 và mở terminal ở thư mục có `requirements.txt`. Dữ liệu đã có trong `data/travel_history.csv`.

### Windows (PowerShell)

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -X utf8 -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m uvicorn web.app:app --host 127.0.0.1 --port 8000
```

### macOS và Linux

```sh
python3.12 -m venv .venv
./.venv/bin/python -m pip install -r requirements.txt
./.venv/bin/python -m uvicorn web.app:app --host 127.0.0.1 --port 8000
```

Nếu lệnh tạo môi trường ở trên không có, dùng `python` hoặc `python3` nếu lệnh đó trỏ tới Python 3.12.

Mở [giao diện tìm đường](http://127.0.0.1:8000/) sau khi máy chủ khởi động. Nhấn `Ctrl+C` trong terminal để dừng.

## Thực nghiệm và kiểm thử

Chạy thực nghiệm trước để tạo bảng kết quả trong `outputs/tables/`.

**Windows (PowerShell)**

```powershell
.\.venv\Scripts\python.exe -m src.experiments
.\.venv\Scripts\python.exe -m pytest -q
```

**macOS và Linux**

```sh
./.venv/bin/python -m src.experiments
./.venv/bin/python -m pytest -q
```

Báo cáo Word được nộp riêng.

## Cấu trúc thư mục

- `data/` - Bản đồ và dữ liệu mô phỏng.
- `src/` - Dự báo thời gian, tìm đường và chạy thực nghiệm.
- `web/` - Giao diện thực nghiệm.
- `tests/` - Kiểm thử thuật toán và Web.
