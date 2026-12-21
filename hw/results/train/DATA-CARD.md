# DATA-CARD · CoolerCheck (soda-bottles v4)

ที่มา: Roboflow Universe `roboflow-100/soda-bottles` รุ่น 4 · CC BY 4.0 · รูปแบบ YOLO · `data.yaml` ต้นฉบับ: `data.yaml`

train = Training Set ทั้งหมด · val = Validation Set ทั้งหมด · **Test Set (216 ภาพ) ไม่ใช้** ทั้งเทรน เลือก checkpoint และเลือก `conf_threshold`

## จำนวนภาพและกรอบต่อคลาส

| split | ภาพ | cola (`coca-cola`) | fanta | sprite | กรอบรวม | เฉลี่ยต่อภาพ | มากสุดต่อภาพ |
|---|---|---|---|---|---|---|---|
| train | 1,547 | 14,556 | 13,535 | 14,665 | 42,756 | 27.6 | 41 |
| val | 486 | 3,144 | 2,993 | 3,207 | 9,344 | 19.2 | 39 |

## สถานะจากเฉลย (R1–R4 + G7)

| split | OK | WARN | ALERT | INVALID |
|---|---|---|---|---|
| train | 1253 | 191 | 103 | 0 |
| val | 217 | 120 | 149 | 0 |

## K6 (ไม่ซ้ำกับชุดวัดผลลับ)

ผ่าน · sha256 ของภาพ train + val (2,033 ภาพ) ไม่ตรงกับ `manifest.csv` ของชุดวัดผลลับเลย
