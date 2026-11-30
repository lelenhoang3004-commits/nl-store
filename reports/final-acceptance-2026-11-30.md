# N&L Store — Báo cáo nghiệm thu cuối

**Ngày:** 30-11-2026
**Commit kiểm tra:** `6d5c18761e048d4daca42fe6bf88a235e9cd4915` (`main`)
**Phạm vi:** nghiệm thu chỉ đọc production; chạy bộ test local; không ghi dữ liệu production, không thanh toán thật, không thay đổi code/deploy.

## Kết luận

Catalog và trang chi tiết sản phẩm production hoạt động; frontend đang phục vụ các asset đã đối chiếu với commit local. Bộ test local đạt 151/151 khi chạy tuần tự. Chưa thể ký nghiệm thu đầy đủ các luồng giao dịch, đăng nhập/phân quyền thực tế, admin, R2 hoặc tính toàn vẹn/backup database vì không có môi trường QA, tài khoản kiểm thử và dịch vụ sandbox tương ứng. Do đó, **chưa kết luận hệ thống hoàn thiện 100% hoặc đủ điều kiện nghiệm thu nghiệp vụ toàn diện**. Có thể trình diễn phần catalog và các trang công khai đã kiểm tra.

## 20 hạng mục nghiệm thu

| # | Hạng mục | Trạng thái | Môi trường và bằng chứng / giới hạn |
|---|---|---|---|
| 1 | Frontend khách hàng | **PASS** | Production: Pages trả 200; trang chủ, danh sách và chi tiết sản phẩm mở được. Product detail 10 và các API public sản phẩm/danh mục trả 200. Trang được kiểm tra trên Chrome; chưa thao tác hết mọi form/route có xác thực. |
| 2 | Frontend quản trị | **CHƯA KIỂM THỬ** | Không có tài khoản admin QA để xác minh CRUD, bảng, modal và luồng upload. Production admin API từ guest trả 401 như mong đợi. |
| 3 | Backend | **PASS** | Local backend tests hiện 132/132; lint đạt. Production Render `/health` trả 200 và báo DB healthy ở lần kiểm tra trước. Health check không thay thế kiểm thử nghiệp vụ đầy đủ. |
| 4 | API | **PASS** | Production API public products/categories/detail trả 200; guest gọi admin products nhận 401. Chưa chạy mutation trên QA. |
| 5 | Database | **BLOCKED** | Không chạy SQL production do thông tin kết nối đã từng xuất hiện trong output công cụ; không có DB QA. Không xác minh quan hệ toàn bộ bảng, lịch sử đơn, thanh toán, backup/restore. Health chỉ xác nhận kết nối đang khỏe. Không có thao tác ghi production. |
| 6 | Xác thực | **CHƯA KIỂM THỬ** | Có test đơn vị cho tách audience admin/customer; chưa có tài khoản QA để kiểm thử đăng nhập, đăng xuất, refresh token và song song phiên thực tế. |
| 7 | Phân quyền | **PASS** | Local có test authorization/permission; guest admin API production bị từ chối 401. IDOR và vai trò thực tế cần danh tính QA để nghiệm thu sâu hơn. |
| 8 | Email và OTP | **CHƯA KIỂM THỬ** | Không có hộp thư/số điện thoại sandbox để gửi và nhận OTP thật. |
| 9 | Google OAuth | **CHƯA KIỂM THỬ** | Không có OAuth QA credentials và redirect callback test. |
| 10 | Hình ảnh và R2 | **CHƯA KIỂM THỬ** | Ảnh sản phẩm production hiển thị và dùng WebP. Không upload/thay ảnh lên R2 trong đợt này. Mã tạo key upload có timestamp và UUID để đổi URL khi thay ảnh, tránh cache immutable một năm giữ ảnh cũ; durability và quyền truy cập R2 chưa được thử đầu-cuối. |
| 11 | Giỏ hàng | **CHƯA KIỂM THỬ** | UI phản hồi optimistic đã đo với API giả lập; không dùng kết quả đó làm bằng chứng backend production. Cần tài khoản và DB QA để thử đồng bộ thật, rollback khi lỗi, thêm nhiều sản phẩm và toast trùng. |
| 12 | Đặt hàng | **CHƯA KIỂM THỬ** | Không tạo đơn production. Checkout chỉ được kiểm tra ở mức điều hướng/validation không ghi dữ liệu; chưa xác minh COD, chống đơn trùng, giá/tồn kho thay đổi đồng thời hoặc hủy/hoàn kho trên QA. |
| 13 | Thanh toán | **BLOCKED** | Không có payment sandbox/webhook QA; không thực hiện giao dịch tiền thật. Chưa xác minh callback và đối soát. |
| 14 | Responsive | **PASS** | Bộ browser test local kiểm tra 15 route ở 31 độ rộng 160–3840px, cả portrait/landscape; không phát hiện tràn ngang hoặc lỗi trang trong phạm vi test. Một số modal/form/bảng tương tác chưa được kiểm tra tại mọi kích cỡ. Mô phỏng viewport 160px không phải smartwatch thật. |
| 15 | Hiệu năng | **PASS** | Đo production trước đó: median sản phẩm/ảnh đầu 1.838 giây; cache 703 ms; LCP 1.452 giây; UI badge giỏ 1,7 ms với API mock; điều hướng mua ngay 181 ms; checkout validation 828 ms. Các số giỏ hàng mock không chứng minh hiệu năng API giao dịch production. Render Free có thể cold-start sau thời gian nhàn rỗi; xem phần giới hạn hạ tầng. |
| 16 | Bảo mật | **CHƯA KIỂM THỬ** | `npm audit` root/backend: 0 vulnerabilities; CORS từ origin lạ bị 403 và không có ACAO; SQLi-shaped public search bị Cloudflare chặn 403. XSS-shaped search được phản hồi dưới JSON; frontend escape giá trị trước khi đưa vào HTML. Đây là kiểm tra có phạm vi, không phải pentest toàn diện; CSRF, IDOR, rate limit, cookie/JWT, upload, webhook và secret rotation chưa được xác minh đầu-cuối. Credential TiDB từng xuất hiện trong output cần được coi là lộ. |
| 17 | Deployment | **PASS** | Production deployment cũ vẫn hoạt động: Cloudflare Pages và Render/API origin đã được kiểm tra trước đó. Thay đổi idempotency hiện tại **chưa deploy**; cần chạy migration trên QA, nghiệm thu tích hợp, rồi lên kế hoạch migration/deploy production riêng. Không sửa `nl-store-1`. |
| 18 | Chất lượng mã nguồn | **PASS** | `npm run lint` đạt; `node --check` 359 JavaScript files đạt; `git diff --check` sạch; không có env file được track trong Git. |
| 19 | Kiểm thử hồi quy | **PASS** | Kiểm tra bổ sung: backend 132/132, frontend tuần tự 32/32, tổng 164/164. Frontend song song giới hạn 2 worker đạt 32/32 sau khi mỗi browser suite có server riêng. |
| 20 | Sẵn sàng bảo vệ Niên luận 2 | **CHƯA KIỂM THỬ** | Có thể trình diễn catalog, trang chi tiết và giao diện công khai đã xác minh. Chưa nên khẳng định nghiệm thu toàn hệ thống vì giao dịch, admin, OAuth/OTP, thanh toán và DB backup chưa được kiểm thử QA thực tế. |

## Kiểm thử và triển khai

- Test backend: **122 passed, 0 failed**.
- Test frontend tuần tự: **29 passed, 0 failed**.
- Tổng: **151/151 passed** ở lần chạy tuần tự cuối.
- Lint: **PASS**. `npm audit` cả root/backend: **0 vulnerabilities**.
- JavaScript syntax: **359/359 files PASS**. `git diff --check`: **PASS**.
- Có một lần chạy browser suite song song bị timeout một test; lần chạy tuần tự lại toàn suite đạt 29/29. Đây là dấu hiệu test browser nhạy với cạnh tranh tài nguyên, không đủ bằng chứng để kết luận lỗi sản phẩm.
- Kiểm tra ổn định bổ sung ngày 30-11-2026: chạy song song frontend riêng đạt 28/29; chạy frontend đồng thời backend đạt 26/29; frontend chạy tuần tự lại đạt 29/29 và backend chạy song song đạt 122/122. Các lỗi khác nhau (browser timeout và một lần overflow ở 160px) không tái hiện tuần tự. Chi tiết ở [final-stability-2026-11-30.md](final-stability-2026-11-30.md).
- Working tree sạch tại thời điểm kiểm tra. Không phát hiện lỗi sản phẩm mới cần sửa; không tạo commit hoặc redeploy.
- Production image/search spot check: 7 sản phẩm active, mỗi sản phẩm có ảnh; biến thể và tồn kho được đọc qua public API. Một sản phẩm Mũ có 6 màu, không có lựa chọn size; bấm Mua ngay thiếu biến thể hiện cảnh báo và không gọi API tạo đơn.

## Bổ sung sau kiểm tra idempotency — 30-11-2026

- Checkout customer qua `POST /cart/checkout` và legacy `POST /orders/my`, cùng endpoint quản trị `POST /orders`, nay yêu cầu `Idempotency-Key`. Key được scope theo actor, hash với payload canonical, và lưu unique trong `checkout_idempotency`. Kết quả JSON được ghi trong cùng transaction với order/payment/inventory; retry trùng chỉ đọc kết quả đã commit, payload khác cùng key trả 409. Frontend dùng key UUID lưu theo customer trong localStorage, giữ key sau timeout/lỗi và xóa khi nhận thành công. CORS cho phép header.
- Unit/regression tests xác nhận replay không lặp order/payment/stock/notifications, key khác payload bị từ chối, frontend retry sau HTTP lỗi dùng lại key và clear sau success. Một lỗi stock thực tế đã được sửa: conditional decrement sản phẩm 0 rows nay làm checkout ném 409 để transaction rollback thay vì tiếp tục commit.
- Schema additive được chuẩn bị ở `database/migrations/20261130_checkout_idempotency.sql` và repair baseline. Không script nào tự chạy migration lúc khởi động. Health check sẽ yêu cầu bảng mới, vì vậy **không deploy bản backend này trước khi migration được chạy trên môi trường đích**.
- Không có biến môi trường/database QA trong workspace. Chưa chạy đồng thời hai POST qua TiDB, payment sandbox/webhook hoặc thử lost-response ở mức mạng với DB thật; những kiểm tra đó vẫn **BLOCKED**. Production không bị thay đổi.
- Browser suites trước đó thất bại không ổn định khi dùng cùng cổng. Mỗi suite hiện tự khởi động static server trên cổng ngẫu nhiên và luôn đóng page/browser/server trong cleanup. `npm run test:frontend:parallel` giới hạn 2 worker; kết quả hiện tại 32/32.

## Việc cần để hoàn tất nghiệm thu

1. Cung cấp tài khoản riêng cho customer/admin QA và môi trường database QA có thể ghi; không gửi credential qua chat.
2. Cấu hình hộp thư/số điện thoại thử nghiệm OTP, OAuth client/redirect QA, payment sandbox cùng webhook và bucket R2 QA.
3. Chạy lại luồng giỏ hàng, checkout, COD, payment callback, hủy/hoàn tồn kho, CRUD admin, upload ảnh và phân quyền trên QA; lưu bằng chứng không chứa dữ liệu cá nhân/secret.
4. Xác minh backup/restore từ bảng điều khiển nhà cung cấp hoặc môi trường QA, không thao tác ghi hay restore đè production.

## Credential database cần luân chuyển

> Thông tin TiDB từng xuất hiện trong output công cụ. Hãy coi credential cũ đã bị lộ. Báo cáo này không đọc lại hay ghi giá trị đó và không thay đổi production.

Quy trình an toàn: tạo user SQL mới chỉ có quyền tối thiểu cho ứng dụng; cập nhật biến môi trường tương ứng trong kho secrets và Render Environment; deploy theo quy trình thường lệ; kiểm tra `/health` cùng API đọc; sau khi xác nhận, thu hồi user cũ. Không đưa giá trị secret vào Git, log, screenshot hoặc chat. Tham khảo [TiDB Cloud SQL users](https://docs.pingcap.com/tidbcloud/configure-sql-users/) và [Render environment variables](https://render.com/docs/configure-environment-variables).

## Giới hạn hạ tầng

Render Free có thể spin down dịch vụ sau thời gian không có request và cần thời gian khởi động lại; xem [Render Free](https://render.com/docs/free). Đây là giới hạn độ sẵn sàng/độ trễ cold start, không phải lý do để tạo keepalive trong đợt nghiệm thu. Không xác minh trạng thái backup DB hoặc SLA khôi phục từ quyền truy cập hiện có.
