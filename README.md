# Tìm đường theo thời gian với hồi quy tuyến tính và TD-A*

Bài tập lớn học phần Trí tuệ nhân tạo (IT6094) của nhóm 01, Trường Công nghệ Thông tin và Truyền thông, Đại học Công nghiệp Hà Nội.

Chương trình dự báo số phút đi qua từng đoạn đường từ dữ liệu mô phỏng của 30 buổi sáng. Khi tìm tuyến, TD-A* tra chi phí theo giờ xe dự kiến đến đầu mỗi đoạn. Giao diện cho phép đổi giờ xuất phát, xem từng bước tìm kiếm và so sánh với cách lấy chi phí tại giờ khởi hành.

## Chạy chương trình

Cài Python 3.12. Sau khi clone hoặc giải nén repo, mở terminal ở thư mục có `requirements.txt`. Lần đầu cần Internet để cài thư viện. Sau đó có thể chạy chương trình và mở giao diện khi máy ngoại tuyến.

### Windows (PowerShell)

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -X utf8 -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m scripts.generate_data
.\.venv\Scripts\python.exe -m uvicorn web.app:app --host 127.0.0.1 --port 8000
```

Nếu máy có Python 3.12 nhưng thiếu lệnh `py`, dùng `python -m venv .venv` cho dòng đầu sau khi kiểm tra `python --version`.

### macOS và Linux

```sh
python3.12 -m venv .venv
./.venv/bin/python -m pip install -r requirements.txt
./.venv/bin/python -m scripts.generate_data
./.venv/bin/python -m uvicorn web.app:app --host 127.0.0.1 --port 8000
```

Nếu lệnh `python3` trên máy trỏ tới Python 3.12, có thể dùng `python3 -m venv .venv` cho dòng đầu.

Mở [giao diện tìm đường](http://127.0.0.1:8000/) khi terminal báo máy chủ đã khởi động. Chọn mô hình **Siêu phẳng đa biến** rồi thử cùng cặp điểm N06 → N25 lúc `06:40` và `07:45`. Bấm **Chạy mô phỏng** rồi xem tuyến được chọn hoặc dùng nút **Tiếp** để theo dõi từng bước. Nhấn `Ctrl+C` trong terminal để dừng. Nếu cổng `8000` đang được dùng, đổi `--port 8000` thành `--port 8001` và mở cổng tương ứng trên trình duyệt.

Lệnh `scripts.generate_data` đọc `data/nodes.csv` và `data/edges.csv` để tạo `data/travel_history.csv`. Chạy lệnh này một lần ở mỗi bản tải mới. Khi mở lại chương trình, chỉ cần chạy dòng `uvicorn`.

## Tạo kết quả thực nghiệm và chạy kiểm thử

Sau khi tạo dữ liệu, chạy hai lệnh dưới đây theo thứ tự. Lệnh đầu ghi bảng số liệu vào `outputs/tables/` và biểu đồ vào `outputs/figures/`. Một ca kiểm thử Web đọc `outputs/tables/routing_benchmark.csv` để đối chiếu với kết quả trả về từ giao diện.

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

Xem `ml_test_metrics.csv` để so sánh sai số của ba mô hình và `routing_benchmark.csv` để xem kết quả từng lượt tìm đường. Cả hai nằm trong `outputs/tables/`.

## Mã nguồn và dữ liệu

- `src/` chứa phần dự báo, tìm đường và chạy thực nghiệm.
- `web/` chứa máy chủ FastAPI và giao diện.
- `scripts/` chứa chương trình sinh dữ liệu, vẽ biểu đồ và dựng ví dụ bốn nút.
- `tests/` chứa kiểm thử thuật toán và Web.
- `data/nodes.csv` và `data/edges.csv` mô tả mạng mô phỏng gồm 25 nút và 80 cạnh có hướng.

Báo cáo Word được nộp riêng.
