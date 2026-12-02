# N&L Store — Báo cáo audit và hoàn thiện website

**Ngày:** 02-12-2026  
**Commit phát hành:** `08d9b8175cf36b0505a4a1b313d5810da165172b` — `Fix checkout CSRF client integration`  
**Commit checkout trước đó:** `b7fea32991384cee108667de2fda8bba6f0e15f5` — `Fix checkout recovery per purchase intent`  
**Phạm vi:** rà soát source và production; sửa lỗi có bằng chứng; kiểm thử bằng mock; production chỉ dùng GET. Không tạo đơn, thanh toán, ghi dữ liệu, chạy DDL/migration hay tạo dịch vụ QA.

## Kết luận

Đã sửa phần lệch giữa cấu hình CSRF production của backend và các client customer/admin. Request ghi, đăng nhập và refresh phiên giờ lấy token từ backend rồi gửi `X-CSRF-Token`. Backend giữ token đã ký hiện có thay vì phát token khác ở mỗi lần bootstrap. Token được khởi tạo khi giao diện tải nên lần bấm đặt hàng không phải chờ request mạng đầu tiên.

Commit đã được push lên `main`. Cloudflare Pages check kết thúc `success`; storefront và admin production đều trả HTTP 200. Render health và public catalog trả HTTP 200; hai lần GET CSRF cùng cookie trả cùng token. Smoke test production trên Chromium không thấy lỗi JavaScript, lỗi mạng hay request ghi.

Đây chưa phải nghiệm thu giao dịch thật. Không có tài khoản/DB QA hay payment sandbox trong phạm vi đã cho phép. Cảnh báo trong ảnh khớp với cơ chế bảo vệ một lần đặt hàng cũ không có dữ liệu đối soát; xem mục **Lỗi còn lại và cách xử lý**.

## Điểm đánh giá có trọng số

Thang điểm đo mức độ có bằng chứng theo từng hạng mục: 0 = hỏng/chưa có; 5 = kiểm tra một phần hoặc chỉ có mock; 8 = hoạt động tốt nhưng còn giới hạn nghiệm thu; 10 = xác minh đầy đủ ở môi trường phù hợp. Đây là đánh giá audit, không phải tỷ lệ giao dịch thành công hay chứng nhận an toàn.

| # | Hạng mục | Trọng số | Trước | Sau | Trạng thái và bằng chứng |
|---:|---|---:|---:|---:|---|
| 1 | Website khách hàng | 6% | 8 | 8 | PASS — production trang chủ, 20 thẻ sản phẩm, asset và điều hướng tải được. |
| 2 | Website admin | 4% | 6 | 7 | MỘT PHẦN — guest/login tải được; login và ghi sản phẩm có mock. Chưa có tài khoản admin QA để thử CRUD production. |
| 3 | Backend và API | 7% | 8 | 8 | PASS trong phạm vi kiểm tra — Render health, catalog, token endpoint 200; backend suite 157/157. |
| 4 | Database và schema | 4% | 3 | 3 | BLOCKED — không truy vấn DB trực tiếp, chạy DDL, migration hay restore. Không khẳng định toàn vẹn dữ liệu/backup. |
| 5 | Xác thực và phiên | 4% | 7 | 8 | MỘT PHẦN — thêm CSRF cho login/refresh/logout liên quan; không đăng nhập tài khoản thật. |
| 6 | Phân quyền | 4% | 8 | 8 | MỘT PHẦN — có unit test và guest admin bị giới hạn; chưa có danh tính QA để kiểm tra IDOR/role production. |
| 7 | Giỏ hàng và checkout | 14% | 5 | 7 | MỘT PHẦN — COD/QR, recovery, khóa theo ý định mua và chống gửi POST lần hai thử bằng mock trên Chromium/WebKit; không tạo đơn production. Attempt cũ không đối soát được vẫn khóa an toàn. |
| 8 | Thanh toán | 4% | 5 | 5 | BLOCKED — không có sandbox/webhook QA; không thử tiền thật. QR/COD kiểm tra bằng fixture. |
| 9 | Cart và wishlist | 4% | 7 | 7 | MỘT PHẦN — optimistic update, rollback và phân vùng tài khoản có browser mock; chưa ghi production. |
| 10 | Responsive | 7% | 9 | 9 | PASS trong phạm vi mô phỏng — 15 route × 31 chiều rộng 160–3840 px trên Chromium và WebKit. |
| 11 | Hiệu năng | 7% | 7 | 7 | MỘT PHẦN — có mẫu browser production mới và số lịch sử; khác điều kiện đo nên không tuyên bố tăng/giảm trực tiếp. |
| 12 | Bảo mật và dependency | 10% | 4 | 5.5 | MỘT PHẦN — tương thích CSRF đã sửa; npm audit root/backend 0 lỗ hổng. Lịch sử GitHub public vẫn chứa dump cũ. |
| 13 | Quyền riêng tư, backup và khôi phục | 4% | 2 | 2 | BLOCKED — không kiểm tra backup provider hoặc restore; không xem dump cục bộ là backup hợp lệ. |
| 14 | Tiếng Việt và accessibility | 4% | 7 | 7 | MỘT PHẦN — rà nhãn/thông báo checkout và enum; chưa chạy audit accessibility chuyên dụng/toàn bộ WCAG. |
| 15 | Lỗi, timeout và phục hồi | 4% | 7 | 8 | PASS cho luồng mock — bounded recovery, đúng order ID, giữ key khi kết quả mơ hồ; không tự retry mù. |
| 16 | Kiểm thử và chất lượng mã | 5% | 8 | 9 | PASS — test, lint, cú pháp và diff check đạt. |
| 17 | Thiết kế UI | 4% | 8 | 8 | PASS theo kiểm tra trực quan giới hạn — giao diện hiện tại nhất quán; đợt này tập trung lỗi giao dịch/bảo mật. |
| 18 | Email, OTP, OAuth và R2 | 2% | 5 | 5 | BLOCKED — không có môi trường QA để chạy end-to-end. |
| 19 | Phát hành | 1% | 8 | 9 | PASS — push main; Cloudflare check success; Render production kiểm tra qua health và token endpoint. |
| 20 | Tài liệu và bảo trì | 1% | 7 | 8 | PASS — cập nhật security review và báo cáo này; không đổi API contract/schema. |
|  | **Tổng** | **100%** |  |  |  |

**Tổng điểm trước:** 63.1/100. **Sau:** 69.3/100 (**+6.2 điểm**). Điểm tăng chủ yếu do sửa tương thích CSRF và thêm bằng chứng checkout/auth. Không cộng điểm giả định cho hạng mục bị chặn bởi môi trường thật.

## Thay đổi đã phát hành

- Thêm helper CSRF dùng chung, lấy token kèm cookie credentials, giữ token trong bộ nhớ và tuần tự hóa bootstrap giữa các tab qua Web Locks khi trình duyệt hỗ trợ.
- Customer client đính kèm token cho POST/PUT/PATCH/DELETE và refresh phiên. Token được khởi tạo sớm để không tăng thời gian lần bấm checkout đầu tiên.
- Admin client bật CSRF mặc định phù hợp backend production; API client, login, logout và refresh đều gửi token.
- Backend tái sử dụng cookie CSRF đã ký còn hợp lệ. Test xác nhận GET lặp không phát token/cookie mới.
- Đồng bộ tham số cache cho entry/modules customer và admin để trình duyệt tải bản sửa.
- Thêm kiểm thử token helper, cookie/token reuse, checkout header, admin login, refresh và ghi sản phẩm.

## Kiểm thử

| Kiểm tra | Kết quả |
|---|---|
| `npm test` chạy tuần tự | Backend **157/157 PASS**; frontend **82/82 PASS** |
| `npm run test:frontend:parallel` | **82/82 PASS** |
| Checkout Chromium (trong test tuần tự) | **25/25 PASS** |
| Checkout WebKit | **25/25 PASS** |
| Admin UI/WebKit: login, refresh token, ghi sản phẩm mock | **6/6 PASS** |
| Responsive Chromium | **17/17 PASS**; 15 route × 31 chiều rộng |
| Responsive WebKit | **17/17 PASS**; 15 route × 31 chiều rộng |
| Backend lint | PASS |
| `node --check` toàn bộ frontend/backend JavaScript | **372/372 PASS** |
| `npm audit --audit-level=low` (root) | 0 vulnerabilities |
| `npm audit --prefix backend --audit-level=low` | 0 vulnerabilities |
| `git diff --check` | PASS |

Browser checkout dùng API mock. Các test này không chứng minh giao dịch thật, DB lock, tồn kho hay webhook production.

## Production smoke test chỉ đọc

- Cloudflare Pages deployment của commit `08d9b81`: check **success**.
- `https://nl-store.pages.dev/customer/`, `/admin/#login`, customer/admin entry modules và asset CSRF: HTTP **200**.
- Render `/health`, `GET /api/v1/products?limit=1&page=1` và hai lần `GET /api/v1/security/csrf-token`: HTTP **200**.
- Trong cùng cookie session, token lần GET thứ hai khớp lần thứ nhất; không ghi/hiển thị giá trị token.
- Chromium production: 20 product cards; admin guest hiện form login; console/page errors = 0, request lỗi = 0, POST/PUT/PATCH/DELETE = 0.
- 1366 px: document width 1366 px. 390 px: document width 390 px. Ảnh evidence: [website-audit-production-home.jpg](evidence/website-audit-production-home.jpg).

**Một mẫu hiệu năng production, Chromium headless 1366×900:** response start 179 ms, DOMContentLoaded 688 ms, load event 911 ms, LCP 2184 ms, CLS 0.0004; ảnh sản phẩm đầu tiên tải xong. Đây là một lần đo, không phải median hay cam kết SLA.

**Số lịch sử để đối chiếu có điều kiện:** audit 01-12 ghi LCP 1452 ms, first product card+image median 1838 ms, warm reload 703 ms và mobile first card 1707 ms. Điều kiện browser không được tái tạo đồng nhất, nên không kết luận hiệu năng tăng/giảm trực tiếp.

## Lỗi còn lại và cách xử lý

1. **Lần checkout cũ chưa có dữ liệu đối soát:** cảnh báo trong ảnh là nhánh cho attempt cũ không có correlation metadata hoặc backend chưa chứng minh attempt chưa tạo order. Ứng dụng giữ khóa để tránh đơn trùng; không thể an toàn tự xóa key, cấp key mới hoặc gửi lại POST chỉ từ browser storage. Checkout “Mua ngay” mới dùng intent/key riêng và đã được kiểm thử; điều này không xác minh trạng thái request cũ. Nếu thông báo còn, hãy kiểm tra mục **Đơn hàng của tôi** trước. Nếu không thấy order, cần hỗ trợ kiểm tra order/payment phía quản trị rồi mới mở lại attempt; không xóa dữ liệu checkout cũ trước bước đối soát.
2. **Dump dữ liệu từng nằm trong Git history public:** `database/restore_tidb_data.sql` không còn trong cây `main` hiện tại, nhưng GitHub API xác nhận lịch sử public vẫn có commit `00e641aff6c13a9cad2a2b48803318d77457e16d` chứa đường dẫn đó. Báo cáo lịch sử ghi file có dữ liệu giống PII/password hashes; nội dung và giá trị không được in lại. Theo giới hạn hiện tại, không rewrite history/force-push, không đổi credential. Rủi ro chưa được xử lý; cần phê duyệt riêng để làm sạch refs và xử lý thông tin đăng nhập/tài khoản bị ảnh hưởng.
3. **Nghiệm thu production còn thiếu:** không có DB/admin QA, payment sandbox, email/OTP/OAuth QA hay bucket R2 riêng. Chưa xác minh giao dịch đầu-cuối, backup/restore, upload, callback, quyền admin thực tế hoặc concurrency với TiDB.

## Thay đổi không thực hiện

Không sửa dữ liệu/schema, không chạy SQL/DDL/migration/restore, không tạo dịch vụ/tài khoản QA, không bật thanh toán thật, không thay credential, không đổi visibility repo và không viết lại Git history. Repo vẫn public theo cấu hình đã cho phép.
