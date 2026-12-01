# N&L Store — Báo cáo nghiệm thu cuối

> **Trạng thái hiện hành — 01-12-2026:** Đây là báo cáo audit lịch sử tại commit ghi bên dưới.
> Các hướng dẫn cũ về tạo TiDB/Render/Cloudflare Pages QA và chạy migration đã bị thay thế:
> chủ dự án quyết định không tạo QA riêng; migration checkout idempotency chưa chạy và đang tắt mặc định.
> Không làm theo các bước QA cũ trong nội dung lịch sử. Xem phần cập nhật cuối báo cáo và
> [kế hoạch phát hành tương thích](../docs/DEPLOY_RENDER_TIDB.md) để biết trạng thái hiện hành.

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

## Bổ sung kiểm tra QA và triển khai — 30-11-2026

### Môi trường và dữ liệu QA

- **BLOCKED:** Không tìm thấy cấu hình hay tài khoản QA đã xác minh. `.env` ở repo root có cấu hình DB cục bộ nhưng tên database không có hậu tố `_qa`/`-qa`, host cũng không được nhận diện là QA. Không in giá trị cấu hình, không kết nối và không chạy SQL trên endpoint này. `backend/.env` không có khóa kết nối DB; process hiện tại không có biến QA.
- Có các file dump/restore cục bộ, gồm `n_l_shop.sql`, `fashion_shop_backup.sql` và `database/restore_tidb_data.sql`; metadata không chứng minh nguồn, tính mới, môi trường nguồn hay khả năng khôi phục. Chưa mở thủ công hoặc import dump; riêng file restore đang track chỉ được quét mẫu tự động, không trích/in giá trị. Chưa xác minh schema QA trước đây còn tồn tại, backup hợp lệ, hay tài khoản admin/customer QA dùng được.

### Migration và tương thích

- **PASS — rà soát tĩnh:** migration chỉ thêm `checkout_idempotency` bằng `CREATE TABLE IF NOT EXISTS`, có khóa chính tự tăng, unique `(actor_scope, idempotency_key)`, index `order_id`, `request_hash` và JSON kết quả. Không có `DROP`, `TRUNCATE`, backfill hay thay đổi bảng/order cũ. Quan hệ tới order là logical qua `order_id` có index, không có foreign key.
- `ascii`/`ascii_bin`, `AUTO_INCREMENT`, unique key và cú pháp `CREATE TABLE` được TiDB tài liệu hóa; xem [TiDB CREATE TABLE](https://docs.pingcap.com/tidb/stable/sql-statement-create-table/), [character sets/collations](https://docs.pingcap.com/tidbcloud/character-set-and-collation/) và [AUTO_INCREMENT](https://docs.pingcap.com/tidbcloud/auto-increment/). ID tự tăng được dùng làm khóa, không dựa vào tính liên tục hoặc thứ tự toàn cục.
- **CHƯA KIỂM THỬ:** migration chưa chạy trên TiDB QA. Runner kiểm tra xác nhận tường minh, hậu tố tên DB và schema/index sau migration; `CREATE TABLE IF NOT EXISTS` không tự sửa một bảng cũ đã tồn tại nhưng sai cấu trúc, khi đó runner phải báo thiếu cột/index.
- Có lệch phiên bản cần tính vào kế hoạch: backend mới từ chối checkout thiếu `Idempotency-Key`; frontend mới gửi custom header mà backend cũ chưa cho phép CORS. Vì vậy không rollout hai phiên bản lệch nhau trong lúc checkout mở; cần maintenance window ngắn hoặc một bản chuyển tiếp đã được QA kiểm chứng. Backend cũ có thể bỏ qua bảng additive, nhưng điều đó không xử lý tương thích header/API.

### Kết quả các phép thử cần chạy trên TiDB QA

| Hạng mục | Trạng thái | Đơn/tồn kho/voucher thực tế |
|---|---|---|
| Migration trên TiDB QA | **CHƯA KIỂM THỬ** | N/A |
| 2, 5, 10, 20 request cùng key; cùng/khác payload; khác actor | **CHƯA KIỂM THỬ** | N/A |
| Timeout, mất mạng, refresh/restart rồi retry | **CHƯA KIỂM THỬ** | N/A |
| Hai khách mua đơn vị tồn cuối, vượt tồn, rollback, hủy/hoàn kho | **CHƯA KIỂM THỬ** | N/A |
| Voucher lượt cuối và dùng đồng thời | **CHƯA KIỂM THỬ** | N/A |
| Payment sandbox, webhook/callback lặp và timeout | **BLOCKED** | N/A |
| Admin/customer, CRUD, COD, OTP, OAuth, R2, phiên đồng thời | **BLOCKED** | N/A |

Không có request nào chạy trên QA trong lượt này, vì thế không có số đơn tạo, tồn trước/sau, lượt voucher, hay kết quả rollback để báo cáo. Kết quả unit/browser kiểm thử cục bộ không được xem là bằng chứng integration với TiDB.

### Regression cục bộ

- `npm test`: **164/164 PASS** (backend 132/132, frontend tuần tự 32/32).
- `npm run test:frontend:parallel`: **32/32 PASS**, 2 worker.
- `npm --prefix backend run lint`: **PASS**.
- `npm audit` và `npm --prefix backend audit`: **0 vulnerabilities**.
- `git diff --check` và `git diff --cached --check`: **PASS**.

### Git và dữ liệu nhạy cảm

- Audit tìm thấy `database/restore_tidb_data.sql` đang được track, chứa dữ liệu giống email/điện thoại/ID người dùng và các password hash. Không trích xuất hay ghi giá trị nào vào log/báo cáo. Đã bỏ file khỏi Git index và bỏ quy tắc cho phép `*.sql` đó được track; bản cục bộ vẫn còn và bị ignore để tránh xóa bản sao hiện có.
- **Còn tồn tại:** các commit lịch sử vẫn chứa file/dữ liệu này. Không viết lại lịch sử hoặc force-push trong lượt này. Cần người quản lý repo phối hợp thu hồi/giới hạn quyền truy cập và quyết định quy trình scrub history; xóa ở commit mới không làm sạch các clone/remote cũ. Scan không thấy PEM private key hoặc URL MySQL có credential trong file văn bản được track hiện tại, nhưng điều đó không phủ nhận phát hiện trên hay thay thế secret scanner chuyên dụng.
- Theo chỉ đạo hiện tại, không luân chuyển credential TiDB; không đọc/in giá trị credential. Không deploy, không ghi production và không thay đổi `nl-store-1`.

### Điều kiện tiếp tục QA và draft production plan

1. Xác nhận database QA đã có hoặc yêu cầu chủ tài khoản tạo riêng, tên rõ `_qa`; xác nhận có thể dùng dữ liệu giả. Nếu cần restore, chỉ thực hiện sau khi xác nhận dump có nguồn gốc và QA là disposable; không dùng backup chứa dữ liệu khách hàng production nếu chưa được xử lý phù hợp.
2. Cấu hình `TIDB_HOST`, `TIDB_PORT`, `TIDB_DATABASE`, `TIDB_USER`, `TIDB_PASSWORD`, `TIDB_ENABLE_SSL=true` trong process/shell QA cục bộ hoặc secret manager QA; không gửi secret qua chat. Dùng user DDL riêng để migration và app user giới hạn quyền cho service QA. Sau đó chạy runner đã có: đặt `$env:CHECKOUT_IDEMPOTENCY_QA_CONFIRMED = "YES"`, chạy `npm --prefix backend run db:migrate-checkout-idempotency:qa`, rồi xóa biến xác nhận. Không dùng runner này với production.
3. Trỏ một Render QA service và Cloudflare Pages preview riêng vào DB/API QA; tạo admin/customer giả lập; cấu hình payment sandbox, webhook, email/SMS test, OAuth redirect QA, R2 bucket QA. Khi QA sẵn sàng, đo số order/payment/notification, stock và voucher trước/sau cho từng barrier test; không gửi thông tin đăng nhập qua chat.
4. Sau khi QA đạt, xác minh backup production và khả năng restore trong provider console. Kế hoạch dự kiến là maintenance checkout, migration additive trước backend, deploy backend chính `nl-store`, deploy frontend cùng đợt, rồi chỉ smoke-test health/API đọc; rollback app bằng phiên bản cũ và giữ bảng additive. Không thay `nl-store-1`, không tạo đơn thật. Kế hoạch này chưa được trình để duyệt vì các điều kiện QA còn BLOCKED.
## Bổ sung xác minh remote và kế hoạch xử lý Git/QA — 30-11-2026

### Remote và phạm vi dữ liệu đã xác minh

- **Đã xác minh qua GitHub API ẩn danh:** `origin` là GitHub và repository đang **public**. Remote `main` tại `6d5c187` khớp remote-tracking ref tại thời điểm kiểm tra; lịch sử của nó chứa `5392c51` và cây hiện tại của remote `main` vẫn có `database/restore_tidb_data.sql`. Vì vậy file từng được push và đang có thể đọc từ repository public.
- Local `main` đang ở `00e641a`, ahead 2 commit so với `origin/main`. Commit `db912d9` và commit bỏ file khỏi index `00e641a` chưa được push. Mình không push. Local working tree sạch; file restore vẫn còn trên máy và bị ignore.
- Ref map: remote `main` và local `main` chứa `5392c51` (local có thêm 2 commit chưa push); remote `payment-momo-sandbox`, local `payment-real-qr` và tag `cleanup-backup-20260724` không chứa commit đó. Remote hiện có nhánh `main`, `payment-momo-sandbox` và tag trên. GitHub API hiện báo 0 public forks và 0 pull requests. Trạng thái branch protection chưa xác minh được bằng quyền hiện có. Điều này không thể loại trừ clone riêng, bản tải xuống, cache SHA, private copy hay snapshot ngoài GitHub.
- Lịch sử Git không có dump SQL thứ hai được nhận diện ngoài file restore này; các SQL còn lại là schema/migration. `n_l_shop.sql` và `fashion_shop_backup.sql` chỉ tồn tại cục bộ, chưa mở/import, không có bằng chứng nguồn gốc hay môi trường tạo. ACL trên các file cục bộ chưa được xác minh.
- Pattern scan tự động trên file restore phát hiện chuỗi giống email/điện thoại/ID và password hash; các giá trị không được in hay sao chép. Hãy coi dữ liệu là thật cho tới khi chủ dữ liệu xác nhận ngược lại.
- Repo không có `render.yaml`, Wrangler config hay workflow deploy trong cây đã kiểm tra. Kết nối auto-deploy ở Cloudflare Pages/Render nằm ngoài repo; không có quyền dashboard để xác nhận. Không push/deploy nào được thực hiện trong lượt này.

### Trạng thái script schema/restore — không dùng các script này cho QA

- `database/repair_tidb_schema.sql` có `USE n_l_shop`; `backend/scripts/apply-tidb-repair.js` chỉ chấp nhận database chính xác `n_l_shop` và confirmation backup/empty. Nó không xác minh host/cluster/user QA.
- `backend/scripts/apply-tidb-restore-data.js` cũng khóa vào `n_l_shop` và nạp dữ liệu người dùng từ file restore. Không dùng cho QA.
- `database/schema.sql` là bootstrap cũ có `DROP TABLE`; không chạy trong QA hoặc production của đợt này.
- Runner `db:migrate-checkout-idempotency:qa` chỉ làm migration checkout; runner kiểm tra hậu tố DB và confirmation, nhưng không kiểm tra cluster host hay quyền của SQL user. Hậu tố `_qa` tự nó không đủ làm bằng chứng an toàn. Cần cluster QA tách biệt, SQL user không có quyền trên production và xác minh `SELECT DATABASE(), CURRENT_USER()`/`SHOW GRANTS` trước DDL.
- Chưa tìm thấy full-schema QA bootstrap an toàn dùng được nguyên trạng cho `n_l_shop_qa`. Không chạy file repair bằng cách đổi biến DB vì câu `USE n_l_shop` bên trong sẽ đổi target.

### Hướng dẫn dựng QA TiDB an toàn

1. Trong TiDB Cloud, kiểm tra project/cluster hiện có trước. Nếu không có QA riêng, tạo cluster riêng cho QA (không dùng cluster production); đặt tên dễ nhận biết như `nl-store-qa`. Tạo database `n_l_shop_qa` trong SQL Editor:

   ```sql
   CREATE DATABASE IF NOT EXISTS `n_l_shop_qa`
     CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci;
   ```

   TiDB tài liệu hóa thao tác tạo database và tùy chọn charset/collation. [Create database](https://docs.pingcap.com/tidbcloud/sql-statement-create-database/)
2. Trong Settings → SQL Users, tạo user migration và user runtime riêng. Chỉ cấp quyền schema QA; runtime cần quyền đọc/ghi nghiệp vụ, migration cần DDL trên QA. Không cấp quyền cluster/global hay production. TiDB Cloud hỗ trợ quản lý SQL users/roles; kiểm tra grants sau khi tạo. [Manage database users and roles](https://docs.pingcap.com/tidbcloud/configure-sql-users/)
3. Giới hạn network allowlist tới nơi chạy QA, lấy hostname/port từ console, bật TLS và xác minh chứng chỉ. TiDB Cloud Starter/Essential yêu cầu TLS cho kết nối tiêu chuẩn. [TLS connections](https://docs.pingcap.com/tidbcloud/secure-connections-to-serverless-clusters/)
4. Không nạp dump cũ có user thật. Hiện không có full-schema runner QA-safe: cần chuẩn bị một bản bootstrap schema-only đã review, đổi và kiểm tra target `n_l_shop_qa`, bỏ mọi dữ liệu seed thật, rồi xác minh database/user/host trước khi chạy. Không chạy `schema.sql`, `apply-tidb-repair.js` hoặc `apply-tidb-restore-data.js` cho mục tiêu này.
5. Đặt `TIDB_HOST`, `TIDB_PORT`, `TIDB_DATABASE=n_l_shop_qa`, `TIDB_USER`, `TIDB_PASSWORD`, `TIDB_ENABLE_SSL=true` trong shell/secret manager QA cục bộ; dùng user migration chỉ cho DDL. Không gửi secret qua chat/log. Trước migration, xác minh `SELECT DATABASE(), CURRENT_USER()` và `SHOW GRANTS` trên cluster QA, xác nhận user không truy cập production. Sau đó mới chạy checkout migration QA runner và kiểm tra schema/index.
6. Dùng Render QA service và Cloudflare Pages preview riêng, endpoint/API riêng; tạo product/variant/voucher giả lập và test admin/customer riêng. Cấu hình payment sandbox/webhook, email/SMS test, OAuth QA redirect, R2 QA bucket. Không nhập dữ liệu khách hàng thật.

### Kế hoạch scrub history — CHƯA THỰC HIỆN, chờ bạn duyệt

1. Giữ repository Public theo yêu cầu. Trước khi scrub history, phối hợp thời điểm cập nhật các refs bị ảnh hưởng; không thay đổi visibility.
2. Lưu bản mirror/bundle mã hóa ở nơi hạn chế quyền; giữ file restore cục bộ riêng theo yêu cầu. Tạo clone/mirror làm việc mới và xác nhận các refs cần giữ, bao gồm các commit local chưa push. Không ghi giá trị trong dump ra log.
3. Sau khi cài `git-filter-repo` bản hỗ trợ `--sensitive-data-removal` trong môi trường làm sạch riêng, chạy rewrite trong clone làm việc cô lập cho mọi nhánh/tag liên quan với path `database/restore_tidb_data.sql`; rà soát changed refs, commit SHA mới và kiểm tra toàn bộ refs sau rewrite. Công cụ hiện chưa có trong môi trường này.
4. Trình diff/ref map để bạn duyệt. Chỉ sau khi bạn cho phép rõ ràng mới cập nhật remote bằng force-with-lease theo từng ref đã liệt kê; không dùng mirror push mù. Điều này đổi SHA các commit sau `5392c51`, có thể ảnh hưởng branch protection, clone cũ và automation.
5. Sau khi remote được làm sạch, phối hợp người có quyền repo liên hệ GitHub Support về cached views/PR refs, yêu cầu clone cũ re-clone, và rà soát fork/cache/snapshot ngoài GitHub. GitHub nêu rõ history rewrite không thu hồi dữ liệu khỏi clone/fork; cached views/PR refs cần làm việc với Support. [GitHub: removing sensitive data](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/removing-sensitive-data-from-a-repository)
6. Vì hash mật khẩu đã xuất hiện công khai, nếu đây là tài khoản thật: ưu tiên reset mật khẩu cho các tài khoản có bản ghi trong dump, thu hồi refresh session/token còn hiệu lực, xử lý riêng tài khoản admin và hướng dẫn người dùng không tái sử dụng mật khẩu. Không thực hiện trên production trong lượt này. Credential TiDB vẫn được tạm hoãn theo chỉ đạo trước.

Không force-push, đổi quyền public/private, chạy backup/restore, tạo QA cluster, deploy hay ghi production. Các bước đó đang chờ thông tin quyền truy cập/duyệt của bạn.
## Cập nhật phạm vi và khả năng tương thích — 01-12-2026

- Chủ dự án quyết định không tạo QA riêng, giữ kiến trúc/chi phí hiện tại. Các runner và tài liệu dành cho tạo TiDB/Render/Pages QA đã được gỡ khỏi cây làm việc; không có dịch vụ nào được tạo.
- Chạy cuối: `npm test` **167/167 PASS** (backend 135/135, frontend 32/32); `npm run test:frontend:parallel` **32/32 PASS**; backend lint **PASS**. Playwright dùng static server cục bộ và mock API, không tạo đơn production.
- Migration `checkout_idempotency` chỉ tạo thêm bảng, không sửa dữ liệu hiện có, nhưng chưa được chạy trên TiDB. Vì backend mới trước đó yêu cầu bảng này, việc triển khai có thể làm health/checkout lỗi. Tính năng hiện được chuyển thành opt-in: mặc định tắt, không bắt buộc bảng trong health, và controller chấp nhận frontend cũ khi tắt. Không bật hoặc chạy migration trong đợt này.
- Lộ trình tương thích nằm trong `docs/DEPLOY_RENDER_TIDB.md`: backend mới trước (flag tắt), xác minh health, frontend cùng commit sau; giữ tự deploy tạm dừng để tránh lệch phiên bản. Không có deploy production trong lượt này.
- Backup cục bộ `n_l_shop.sql` (80,929 byte) và `fashion_shop_backup.sql` (162,952 byte) tồn tại, bị ignore, mỗi file có 17 `CREATE TABLE`, 16 `INSERT` và 17 `DROP TABLE`. `database/restore_tidb_data.sql` cũng còn ở máy và bị ignore. Không chạy restore vì các dump có thao tác `DROP`; chúng chỉ mô tả 17 bảng, trong khi repair schema liệt kê 23 bảng. Chưa xác minh backup TiDB hiện tại hoặc khả năng phục hồi; không xem các dump này là backup production đầy đủ.
- GitHub vẫn Public. Local tree đã bỏ `database/restore_tidb_data.sql` và giữ bản cục bộ ignored; remote main vẫn còn file cho tới khi commit cleanup được push. Không rewrite history/force-push; giá trị nhạy cảm vẫn có thể nằm trong lịch sử public.
- Không thay credential, dữ liệu, schema hay dịch vụ production; không có giao dịch thật.
