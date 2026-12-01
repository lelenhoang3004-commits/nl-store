# N&L Store — Ultra performance final audit

**Ngày:** 01-12-2026
**Phạm vi:** audit mã customer/admin, chạy test local/mock, lint, dependency audit và kiểm tra cú pháp. Không thay đổi source, dữ liệu, schema, credentials, dịch vụ hay production.

## Kết quả

Không tìm thấy regression hiệu năng hoặc lỗi giao diện có thể xác nhận trong lần audit này. Các cải tiến trước đó vẫn hiện diện: public catalog cache với stale-while-revalidate và request deduplication; product cards dùng dữ liệu gọn; WebP và cache header cho asset; optimistic cart badge; Buy Now mở checkout sớm nhưng chỉ cho đặt hàng sau khi backend xác minh giá/tồn kho; admin router hủy GET của route cũ.

Không thêm smart prefetch hoặc query/database thay đổi: lần này không có trace hoặc profile mới chỉ ra lợi ích đủ lớn để biện minh cho request thêm. Không có số đo CPU/RAM, INP thực địa hay độ trễ TiDB mới nên không suy diễn các chỉ số đó.

## Kiểm thử lần này

| Kiểm tra | Kết quả |
| --- | --- |
| `npm test` | **167/167 PASS** (backend 135, frontend 32) |
| `npm run test:frontend:parallel` | **32/32 PASS** |
| Backend lint | **PASS** |
| `npm audit` root | **0 vulnerabilities** |
| `npm --prefix backend audit` | **0 vulnerabilities** |
| `node --check` toàn bộ JavaScript frontend/backend | **PASS** |
| `git diff --check` | **PASS** |

Các browser test dùng static server và mock API. Chúng kiểm tra luồng catalog/cache, cart, Buy Now, checkout gating, các viewport customer/admin đã có trong suite; chúng không đo thời gian xử lý TiDB hoặc xác nhận write path production.

## Số liệu hiệu năng gần nhất đã có

Các số sau được ghi trong [báo cáo tối ưu hiệu năng trước](performance-optimization-2026-11-30.md), không được đo lại trong audit này:

| Chỉ số | Trước tối ưu được ghi nhận | Sau tối ưu được ghi nhận |
| --- | ---: | ---: |
| Card + ảnh sản phẩm đầu tiên, desktop | median 2,224 ms | median 1,838 ms |
| Product list API | median 819 ms | median 701 ms |
| Tải lại có cache đến ảnh card đầu tiên | 1,170 ms | 703 ms |
| Trang mobile mới, đến ảnh card đầu tiên | 2,352 ms | 1,707 ms |
| LCP desktop | median 1,780 ms | median 1,452 ms |
| CLS desktop | 0.00023–0.00043 | 0.00024–0.00038 |
| 7 ảnh nguồn PNG → thumbnail/medium WebP | 13.87 MB | 824,548 bytes |

Đây là quan sát ở các lần chạy trước; API và page timing chịu ảnh hưởng của Render, edge cache và mạng. Chúng không phải bảo đảm latency hiện tại hay p75 INP. Chưa có benchmark admin có xác thực, checkout ghi dữ liệu, TiDB query timing, tải lớn hoặc cold-start trong lần này. Render Free cold-start vẫn là giới hạn của hạ tầng; không thêm keep-alive.

## Kết luận triển khai

Audit không tạo source diff vì không phát hiện điểm nghẽn mới có bằng chứng. Migration idempotency vẫn chưa chạy và feature flag tiếp tục mặc định tắt. Không deploy hoặc push trong audit này; nhánh còn chứa commit local chưa push, vì vậy cần dùng kế hoạch phát hành đồng bộ frontend/backend trong [hướng dẫn deploy](../docs/DEPLOY_RENDER_TIDB.md). Không chạy đơn hàng thật, payment, DDL hoặc production write.
