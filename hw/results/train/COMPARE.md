# COMPARE · CoolerCheck (M4)

> โครงร่างเตรียมไว้ก่อนเช่าเครื่อง · ตัวเลขทุกช่องเติมหลังรันจริงด้วย `python3 hw/app/ai/eval/compare.py --results-dir hw/results` (ห้ามพิมพ์ตัวเลขเอง)

## 1 · ตัวชี้วัดบน Validation Set (486 ภาพ · คำนวณซ้ำจาก `val_predictions.jsonl`)

| โมเดล | M | error | `status_agreement` | `wape_cola` | `wape_fanta` | `wape_sprite` | `wape_total` |
|---|---|---|---|---|---|---|---|
| Baseline (`baseline.pt` · จบ epoch 3) | | | | | | | |
| โมเดลที่เทรน (`best.pt`) | | | | | | | |

`conf_threshold` = ___ · `imgsz` = ___ (เลือกบน validation เท่านั้น · `val-selection.json`) · ใช้ค่าเดียวกันทั้ง 2 โมเดล

## 2 · รายการของชุดวัดผลลับที่ดูด้วยตาแล้วโมเดลที่เทรนตอบผิด (ไม่เกิน 10 · ≥ 80% ต้องผิดจริง)

ตั้งต้นจากรายการที่ `compare.py` พิมพ์ (สถานะของ trained ต่างจาก baseline) แล้วเปิดภาพนับเอง · ลงเฉพาะภาพที่นับเองแล้วมั่นใจว่าผิด

| `id` | `answer` ของโมเดล | นับด้วยตา | สาเหตุ |
|---|---|---|---|
| | | | |

**จัดกลุ่มสาเหตุ:** (เช่น ขวดซ้อนกัน/ถูกบัง · แสงสะท้อนกระจก · ขวดล้ม/หันข้าง · ขวดนอกตู้ · ฉลากคล้ายกัน)

## 3 · Overfitting (อ้าง `train-log.csv` · `val-log.csv` ≥ 2 epoch)

| epoch | train_loss | val_loss | val mAP50 |
|---|---|---|---|
| | | | |

ข้อสรุป: ___ · สิ่งที่ควรทำต่อ: ___
