# Tìm đường theo thời gian với hồi quy tuyến tính và TD-A*

Bài tập lớn học phần Trí tuệ nhân tạo (IT6094), nhóm 01, Đại học Công nghiệp Hà Nội.

Hệ thống dự báo thời gian qua từng cạnh bằng ba mô hình hồi quy tuyến tính, sau đó dùng TD-A* để tìm tuyến có thời gian dự báo nhỏ nhất. Trọng số được tra tại thời điểm **đến đầu mỗi cạnh**. Dữ liệu giao thông được mô phỏng trong 30 ngày, chia thành 20 ngày huấn luyện, 5 ngày xác thực và 5 ngày kiểm tra.

## Chạy demo

Tải ZIP của nhánh chứa bản demo rồi giải nén, hoặc dùng Git khi lấy mã lần đầu.

```sh
git clone --branch feature/td-astar-presentation https://github.com/justsmthlikeyou/time-dependent-route-planner.git
cd time-dependent-route-planner
```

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

Khi chạy lại, chỉ cần dùng lệnh `uvicorn` ở dòng cuối của nhóm lệnh tương ứng. Máy chủ huấn luyện các mô hình lúc khởi động. Chờ thông báo `Application startup complete` rồi mở trang. Nếu cổng 8000 đang bận, đổi `--port 8000` thành `--port 8001` và đổi cổng trong các liên kết bên dưới.

## Thử nhanh trên giao diện

1. Chọn **Ví dụ 4 nút** → **07:05** → **Đến kết quả**. Tuyến qua Chợ mất 11 phút.
2. Đổi sang **07:20** → **Theo cạnh** → **Xem toàn bộ**. Bấm **Tiến** dưới bản đồ ba lần đến cảnh 4/8. Trường đã vào OPEN với chi phí 17 phút nhưng Hồ có độ ưu tiên cao hơn.
3. Bấm **Tiến** một lần nữa, chọn **Chi tiết** → dòng 1. Dùng **Tiếp** ở bảng công thức để xem đường qua Hồ giảm chi phí từ 17 xuống 14 phút. Nút **Đến kết quả** hiển thị tuyến Nhà → Hồ → Trường.
4. Chọn **Mạng 25 nút** → **Kịch bản** → **Kịch bản bảo vệ**. Tuyến N06 → N25 lúc 07:20 dùng mô hình siêu phẳng đa biến. [Xem khi đích vừa vào OPEN](http://127.0.0.1:8000/?departure=07:20&model=linear_hyperplane&step=48) để kiểm tra vì sao N20 được xét trước N25.

## Thực nghiệm và kiểm thử

Để kiểm thử Python trên bản tải mới, chạy thực nghiệm trước để tạo bảng kết quả trong `outputs/tables/`. Thư mục này do chương trình tạo và được Git bỏ qua.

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

Nếu có Node.js 22 trở lên, chạy thêm kiểm thử trình phát bằng `node --test tests/replay.test.mjs tests/player.test.mjs tests/math.test.mjs`. Không cần Node.js để mở web.

Có thể kiểm tra kết quả dự báo trong `ml_test_metrics.csv`, so sánh tuyến trong `routing_benchmark.csv` và xem từng bước của ví dụ nhỏ trong `verification_4node_trace.json`. Các tệp này nằm trong `outputs/tables/`. Báo cáo Word được nộp riêng.

## Cấu trúc thư mục

- `data/` - Bản đồ và dữ liệu mô phỏng.
- `src/` - Dự báo thời gian, tìm đường và chạy thực nghiệm.
- `web/` - Giao diện thực nghiệm.
- `tests/` - Kiểm thử thuật toán và Web.

## Điều khiển và đọc kết quả

Sau khi cài các gói Python, giao diện chạy trên máy chủ cục bộ, không cần Internet hay thư mục `outputs`. Không mở trực tiếp file HTML.

- **Theo nút** trình bày một cạnh tiêu biểu và kết quả chung của mỗi lần mở rộng. Bấm “Xem … cạnh” để kiểm tra từng quyết định. **Theo cạnh** phát cả các lần bỏ qua. Bộ đếm dưới bản đồ là vị trí trong lịch sử phát lại, khác với số nút đã mở rộng.
- Bấm vào nút hoặc đoạn đường để xem chi phí tại bước hiện tại. Mở **Lý thuyết** để xem công thức và điều kiện dừng.
- **Xem toàn bộ** hiện các phép tính chính. **Thay số từng bước** thay từng hạng tử trên cùng một dòng KaTeX. Ví dụ 4 nút mặc định dùng từng bước, mạng 25 nút mở ở chế độ toàn bộ. Đổi cách xem độc lập với **Theo cạnh / Theo nút** và **Đầy đủ / Tinh gọn** của OPEN.
- Khi đang xét cạnh, dùng **Chi tiết** để chọn một dòng, **Từ đầu** để phát lại phép tính hoặc **Shift + ← / →** để lùi và tiến từng dòng. Dùng nút phát dưới bản đồ để tiếp tục. [Thử thay số ở E05](http://127.0.0.1:8000/?departure=07:20&model=linear_hyperplane&step=23&math=step&part=7) hoặc [so sánh hai đường tới N10](http://127.0.0.1:8000/?departure=07:20&model=linear_hyperplane&step=17&math=step&part=9).
- Ở **Hồi quy ML**, chọn một dòng để đi tới phép tính. Với siêu phẳng, bấm số thứ tự trong bảng để xem từng đặc trưng và tích tương ứng. Tại **Thực nghiệm**, bấm **Xem phép tính** ở từng mô hình để xem chênh lệch và tiết kiệm. Các số được làm tròn khi hiển thị. Quyết định A* được đọc từ lịch sử của bộ tìm đường.
- Thư viện KaTeX 0.16.22, [giấy phép MIT](web/static/vendor/katex/LICENSE) và các font WOFF2 nằm tại `web/static/vendor/katex/`. Khi sao chép để trình chiếu, giữ nguyên thư mục này. Nếu trình duyệt bật giảm chuyển động, giao diện chuyển thẳng giữa các dòng.
- Nhấn Space để phát hoặc dừng, ← và → để lùi hoặc tiến, V đổi mật độ, F bật hoặc tắt trình chiếu. Esc đóng chi tiết hoặc thoát toàn màn hình. Khi đang thao tác với ô nhập, thanh trượt hoặc danh sách, dùng phím theo điều khiển đó.
- Trên mạng 25 nút, khung giờ xuất phát là 06:30–08:40. Khi xe đến một cạnh sau 09:00, hệ thống dùng chi phí tại biên 09:00.
