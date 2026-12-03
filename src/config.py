# Cấu hình hằng số chung, lưới thời gian, chia tập 20/5/5 và 4 cặp O-D

from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = PROJECT_ROOT / "data"
OUTPUTS_DIR = PROJECT_ROOT / "outputs"
TABLES_DIR = OUTPUTS_DIR / "tables"
FIGURES_DIR = OUTPUTS_DIR / "figures"

RANDOM_SEED = 42
TIME_START_MIN = 390  # 06:30
TIME_END_MIN = 540    # 09:00
TIME_GRID_5MIN = list(range(TIME_START_MIN, TIME_END_MIN + 1, 5))
TIME_GRID_1MIN = list(range(TIME_START_MIN, TIME_END_MIN + 1))
DEPARTURE_START_MIN = TIME_START_MIN
DEPARTURE_END_MIN = 520  # 08:40
DEPARTURE_TIMES_MIN = list(range(DEPARTURE_START_MIN, DEPARTURE_END_MIN + 1, 10))

# 4 khung giờ đánh giá (5 / 3 / 3 / 3 mốc)
TIME_WINDOW_SLOTS = {
    "off_peak": [390, 400, 410, 510, 520],
    "rising_transition": [420, 430, 440],
    "peak": [450, 460, 470],
    "clearing_transition": [480, 490, 500],
}
TIME_WINDOW_LABELS_VI = {
    "off_peak": "Thấp điểm", "rising_transition": "Chuyển pha — Tăng tắc",
    "peak": "Cao điểm", "clearing_transition": "Chuyển pha — Giảm tắc",
}

# Chia dữ liệu 30 ngày theo nguyên ngày: 20 Train / 5 Val / 5 Test
NUM_DAYS = 30
TRAIN_DAYS = list(range(1, 21))
VAL_DAYS = list(range(21, 26))
TEST_DAYS = list(range(26, NUM_DAYS + 1))

# Tham số sinh dữ liệu giao thông (Công thức 4)
DAY_SHIFT_STD = 6.0
DAY_SHIFT_CLIP = (-12.0, 12.0)
ALPHA_MEAN = 1.0
ALPHA_STD = 0.15
ALPHA_CLIP = (0.7, 1.3)
NOISE_REL_STD = 0.04

# 3 mô hình Hồi quy tuyến tính
MODEL_KEYS = ("linear_single", "linear_2phase", "linear_hyperplane")
MODEL_NAMES = {"linear_single": "Đường thẳng đơn", "linear_2phase": "Đường thẳng 2 pha", "linear_hyperplane": "Siêu phẳng đa biến"}

# 4 cặp điểm đi - đến khóa cứng (OD1..OD4)
OD_PAIRS = [
    {"od_id": "OD1", "origin": "N06", "destination": "N25", "description": "Khu dân cư Tây → Trường Đại học Đông"},
    {"od_id": "OD2", "origin": "N07", "destination": "N23", "description": "Khu đô thị Nam → Ký túc xá"},
    {"od_id": "OD3", "origin": "N11", "destination": "N25", "description": "Ngã tư Phố cổ → Trường Đại học Đông"},
    {"od_id": "OD4", "origin": "N05", "destination": "N21", "description": "Ngã tư Ven hồ Tây → Trung tâm Y tế"},
]


def get_day_split(day_id):
    if TRAIN_DAYS[0] <= day_id <= TRAIN_DAYS[-1]:
        return "train"
    if VAL_DAYS[0] <= day_id <= VAL_DAYS[-1]:
        return "val"
    if TEST_DAYS[0] <= day_id <= TEST_DAYS[-1]:
        return "test"
    raise ValueError(f"day_id phải nằm trong 1..{NUM_DAYS}, nhận {day_id}")


def get_time_window(minute_of_day):
    minute = float(minute_of_day)
    if not TIME_START_MIN <= minute <= TIME_END_MIN:
        raise ValueError(f"Giờ phải nằm trong [{TIME_START_MIN}, {TIME_END_MIN}], nhận {minute_of_day}")
    if minute < 420 or minute >= 510:
        return "off_peak"
    if minute < 450:
        return "rising_transition"
    if minute < 480:
        return "peak"
    return "clearing_transition"


def format_minutes(minute_of_day):
    total = int(round(minute_of_day))
    return f"{(total // 60) % 24:02d}:{total % 60:02d}"
