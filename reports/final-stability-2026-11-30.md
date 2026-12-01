# N&L Store — Kiểm tra ổn định cuối

> **Trạng thái hiện hành — 01-12-2026:** Đây là báo cáo audit lịch sử tại commit ghi bên dưới.
> Các hướng dẫn cũ về tạo TiDB/Render/Cloudflare Pages QA và chạy migration đã bị thay thế:
> chủ dự án quyết định không tạo QA riêng; migration checkout idempotency chưa chạy và đang tắt mặc định.
> Không làm theo các bước QA cũ trong nội dung lịch sử. Xem phần cập nhật cuối báo cáo và
> [kế hoạch phát hành tương thích](../docs/DEPLOY_RENDER_TIDB.md) để biết trạng thái hiện hành.

**Ngày:** 30-11-2026
**Commit ứng dụng:** `6d5c18761e048d4daca42fe6bf88a235e9cd4915`
**An toàn dữ liệu:** chỉ chạy test local và đọc mã; không gọi API ghi production, không reset/seed DB, không tạo đơn hay thanh toán thật.

## Kết quả tổng quan

- Backend chạy đồng thời với lượt frontend thử nghiệm: **122/122 PASS**.
- Frontend chạy song song mặc định, khi đồng thời với backend: **26/29 PASS, 3 lỗi**. Hai lỗi là test browser timeout chờ sản phẩm/checkout; lỗi thứ ba báo trang lịch sử đơn tràn ngang ở 160px.
- Frontend chạy song song riêng một lượt: **28/29 PASS, 1 lỗi** do timeout chờ danh sách sản phẩm trong test thêm giỏ.
- Chạy lại frontend tuần tự: **29/29 PASS**.
- Lỗi thay đổi giữa các lượt và đều hết khi chạy tuần tự. Kết quả phù hợp với tranh chấp tài nguyên browser/local test server; chưa có bằng chứng cho thấy đây là concurrency bug trong ứng dụng. Lỗi overflow 160px chỉ xảy ra một lần; suite tuần tự kiểm tra lại cùng route/width và đạt.

## Vì sao suite browser nhạy với chạy song song

Hai file Playwright (`cart-checkout-interaction.test.js`, `responsive-viewport.test.js`) mỗi file khởi chạy một Chromium riêng nhưng cùng mặc định dùng frontend local tại `http://127.0.0.1:8765`. Trong lúc chạy đồng thời, nhiều browser chuyển route, tải asset và thay viewport trên cùng server; thao tác điều hướng, tạo DOM và kiểm tra visibility có deadline hữu hạn. Khi cả backend tests cũng chạy, Node/Chrome tranh CPU và I/O thêm. Điều này có thể làm test không kịp thấy element trước timeout dù lần chạy kế tiếp và chạy tuần tự đều qua.

Các mock API được đăng ký trong từng Playwright browser context, không phải một biến dùng chung giữa test context. Static frontend server chỉ phục vụ file. Vì vậy bằng chứng hiện tại chỉ xác nhận độ nhạy của test harness với tải, không xác định một race của mã frontend.

Lệnh ổn định để chạy browser suite:

```powershell
node --test --test-concurrency=1 frontend/tests/*.test.js
```

Có thể chạy backend suite song song riêng; lượt vừa kiểm tra đạt 122/122. Nếu muốn CI chạy browser tests song song, cần cấp server/browser worker cô lập cho mỗi worker và tài nguyên đủ; chưa cần đổi ứng dụng chỉ để che timeout.

## Rà soát concurrency trong mã

| Khu vực | Đã xác minh tĩnh | Giới hạn |
|---|---|---|
| Pool DB | `DatabaseClient` khởi tạo một pool dùng chung; pool cấu hình `waitForConnections`, connection limit mặc định 10, queue không giới hạn. Lifecycle tests kiểm tra pool không bị thay sau health failure, đóng idempotent, và connection đến muộn được release khi acquire timeout. | Test dùng pool giả, không đo tải hay starvation trên TiDB QA. |
| Transaction | Wrapper lấy connection riêng, `beginTransaction` → callback → commit; lỗi thì rollback; `finally` release connection. Có unit tests cho rollback luồng trạng thái/hủy đơn. | Không kiểm chứng isolation/lock behavior của DB production hoặc QA thật. |
| Tồn kho | Checkout khóa product row `FOR UPDATE`; lấy variant có khóa; cập nhật variant bằng câu lệnh atomic `stock >= quantity`, nếu không cập nhật thì checkout ném conflict và transaction rollback. Hủy đơn đọc khóa order và phục hồi tồn kho trong transaction. | Chưa chạy nhiều checkout đồng thời trên DB QA; không đọc/ghi production. `updateProductInventory` có điều kiện `stock >= quantity` nhưng caller không kiểm tra `affectedRows`; nếu product stock đã lệch so với variant stock trước đó, dữ liệu tổng có thể lệch thêm. Chưa có bằng chứng production/QA cho tình trạng lệch nên chưa sửa. |
| Giỏ hàng | UI checkout khóa submit trên cùng form (`isSubmitting`/`orderSubmitted`); add-to-cart dùng optimistic badge, rollback khi API lỗi; test mock kiểm tra hai lần add và rollback. | Khóa trình duyệt không bao phủ tab khác, reload hoặc request gửi lại. Chưa thử đồng bộ hai tab với backend thật. |
| Tạo đơn trùng | Cùng một form chặn submit lặp khi request đang chạy và giữ trạng thái đã đặt khi thành công. | Không thấy idempotency key/unique request key phía API checkout. Gửi lại POST từ tab khác sau timeout có thể tạo đơn thứ hai nếu tồn kho còn đủ. Chưa chứng minh bằng giao dịch QA, nên đánh dấu **rủi ro/chưa nghiệm thu**, không khẳng định đã xảy ra trên production. |
| Cache | Public catalog cache chỉ cho phép GET catalog public; request có Authorization/credentials và endpoint private không được lưu. Cache memory và localStorage chỉ dành dữ liệu danh mục public. | Chưa test đồng thời nhiều tab trên trình duyệt thật. |
| Biến toàn cục | Test frontend thay global `window`/`document`/`fetch` trong các test Node; các test có khôi phục state được rà trong những test tương ứng. Browser test tách context. | Việc chạy nhiều Chrome tiến trình vẫn tranh tài nguyên OS, dù global JavaScript không dùng chung giữa process/context. |

## Kết luận về lỗi chạy song song

**Có lỗi test khi chạy song song.** Tái hiện được timeout browser không ổn định và một lần lỗi viewport 160px; các lỗi không tái hiện ở lần tuần tự hoàn chỉnh. Chưa phát hiện bằng chứng về race trong ứng dụng từ các test này. Đây không phải căn cứ để sửa UI hoặc tối ưu ứng dụng. Giữ nguyên mã frontend hiện tại và chạy browser suite tuần tự trong CI.

**Chưa thể xác nhận chống trùng đơn đầu-cuối.** Có chặn double-submit trong một form; API không có idempotency key quan sát được trong flow checkout. Cần xác minh trên QA bằng hai tab/request trước khi kết luận hoặc thay đổi thiết kế lưu trữ. Tương tự, lock tồn kho có trong mã nhưng chưa stress-test với DB thật.

## Báo cáo nghiệm thu và kiểm tra Git

- `reports/final-acceptance-2026-11-30.md` có đủ 20 hạng mục, trạng thái PASS/FAIL/CHƯA KIỂM THỬ/BLOCKED, phân biệt local/production và ghi giới hạn QA.
- Ở snapshot kiểm tra trước, báo cáo nghiệm thu còn untracked; trạng thái này đã thay đổi sau khi báo cáo được lưu vào repo.
- Scan trước đó không phát hiện file `.env`/private key hoặc mẫu PEM/URL database trong file được track, nhưng chưa bao phủ dữ liệu cá nhân trong dump SQL. Audit bổ sung bên dưới phát hiện và xử lý một file dump có dữ liệu nhạy cảm; không kết luận lịch sử Git đã được làm sạch.
- Ở snapshot trước, working tree chỉ có báo cáo mới; cập nhật trạng thái cuối cùng được ghi ở phần bổ sung bên dưới.

## Cần người dùng hỗ trợ để nghiệm thu QA

1. Tạo một TiDB cluster/database QA độc lập (hoặc DB MySQL QA tương thích), không dùng production; tạo app user quyền tối thiểu, tách quyền DDL migration khỏi quyền runtime nếu quy trình cho phép.
2. Cấp một Render QA service riêng với cùng commit, biến môi trường QA riêng, SSL/TLS bật và connection limit phù hợp giới hạn DB QA. Không trỏ QA service về production.
3. Tạo tài khoản customer QA riêng và admin QA với đúng role cần kiểm tra; dùng email/số điện thoại giả lập hoặc sandbox, dữ liệu đơn hàng giả.
4. Cấu hình payment sandbox/webhook, OAuth client redirect QA, hộp thư/SMS test, bucket R2 QA và domain CORS QA. Không gửi secret qua chat; nhập trực tiếp vào secret manager/dashboard.
5. Chạy kiểm thử concurrency có barrier đồng bộ: gửi đồng thời cùng checkout/request key và xác nhận chỉ một đơn; chạy nhiều đơn với tổng số lượng lớn hơn tồn kho và xác nhận tổng thành công không vượt tồn kho; thử lỗi giữa transaction rồi xác nhận order/payment/inventory rollback cùng nhau; thêm giỏ ở hai tab và xác minh tổng quantity.
6. Lưu request ID, số lượng đầu/cuối và trạng thái test đã làm sạch trong QA; không dùng dữ liệu khách hàng thật. Chỉ sau đó mới quyết định có cần idempotency key hoặc xử lý lệch stock.

## Luân chuyển credential TiDB đã lộ

Không đọc lại, in ra, hoặc dán credential cũ vào chat. Thực hiện từ dashboard/secret manager:

1. Tạo database user mới với quyền tối thiểu trên schema ứng dụng; không cấp quyền quản trị cluster. Nếu ứng dụng còn cần migration, dùng credential migration riêng, không dùng tài khoản runtime.
2. Cập nhật biến môi trường database trên Render service chính từ dashboard; nhập secret trực tiếp vào trường bảo mật. Không sửa file `.env` đang theo dõi hoặc đưa secret vào log.
3. Deploy service theo quy trình bình thường, chờ healthy; đọc `/health` và gọi API public chỉ đọc để xác nhận kết nối. Theo dõi log đã che secret.
4. Khi service ổn định, thu hồi user/credential cũ trong TiDB. Kiểm tra lại API và lưu thời điểm rotation, không lưu giá trị bí mật.

Không tự thực hiện các bước này trong đợt hiện tại vì chúng thay đổi production; rotate cần bạn thao tác/ủy quyền production riêng. Tham khảo [TiDB Cloud SQL users](https://docs.pingcap.com/tidbcloud/configure-sql-users/) và [Render environment variables](https://render.com/docs/configure-environment-variables).

## Bổ sung: sửa test isolation và idempotency checkout — 30-11-2026

### Test isolation

Hai Playwright suite nay tự mở static server riêng tại cổng ephemeral thay vì mặc định dùng chung `127.0.0.1:8765`. Mỗi route test luôn đóng page trong `finally`; suite luôn đóng browser rồi server kể cả khi cleanup browser lỗi. `RESPONSIVE_BASE_URL` vẫn được hỗ trợ để chạy against server đã cấu hình rõ ràng. Root scripts mới:

- `npm test`: backend rồi frontend tuần tự.
- `npm run test:frontend`: frontend tuần tự, một worker.
- `npm run test:frontend:parallel`: frontend giới hạn 2 worker.

Kết quả sau thay đổi: **frontend parallel 32/32 PASS**, **backend 132/132 PASS**, **toàn bộ tuần tự 164/164 PASS**. Chưa đo trực tiếp mức dùng CPU/RAM; song song toàn repo vẫn không phải lệnh mặc định. Hai worker browser đã qua một lượt kiểm tra sau khi server được cô lập.

### Idempotency API

Đã bao phủ các endpoint có thể tạo order: customer `POST /cart/checkout`, customer legacy `POST /orders/my`, và admin `POST /orders`. Header bắt buộc `Idempotency-Key` được thêm vào CORS allowed headers. Repository ghi claim và kết quả trong cùng transaction; unique key `(actor_scope, idempotency_key)` là cơ chế liên process/instance, không phụ thuộc bộ nhớ RAM. Actor scope khác nhau giữa customer/admin và ràng buộc với ID người dùng. Fingerprint SHA-256 trên payload canonical; cùng key + payload trả lại order đã tạo; cùng key + payload khác trả `409 IDEMPOTENCY_KEY_REUSED`. Replay trả HTTP 200, lần tạo mới trả 201. Payment guide snapshot được lưu, còn thông tin order được đọc lại bằng order ID. Kết quả được persist trước commit nhưng HTTP success chỉ được trả sau khi transaction runner hoàn tất commit.

Frontend checkout lưu UUID theo customer trong localStorage. Timeout/HTTP error giữ key để retry; response success xóa key, do đó lượt checkout mới tạo key mới. Browser test mô phỏng lần POST đầu lỗi rồi retry và xác nhận key giống nhau. Backend unit test xác nhận cùng key không lặp side effects và payload khác bị 409.

### Lỗi tồn kho đã sửa

Rà soát phát hiện `UPDATE products ... WHERE stock >= quantity` bỏ qua `affectedRows`; checkout có thể tiếp tục sau khi conditional decrement không cập nhật row (ví dụ stock aggregate không đủ/không còn). Repository hiện trả `null` nếu update không ảnh hưởng đúng một row; CartService ném 409 và dừng trước khi ghi idempotency completion. Với transaction thật, order/payment/variant/voucher/notification thay đổi trước đó trong transaction được rollback. Regression unit test xác nhận không ghi completion khi decrement thất bại.

### Giới hạn bắt buộc trước production

Workspace không có cấu hình DB QA (`QA_*`, `DATABASE_URL`, `TIDB_*`, `DB_HOST/DB_NAME` không có trong process environment). Vì vậy chưa chạy migration hoặc integration tests với TiDB; không có bằng chứng thực nghiệm cho hai request đồng thời, lock wait, transaction rollback trên DB, stock cạnh tranh, voucher race, webhook lặp hoặc thanh toán sandbox. Code/migration đã được kiểm thử local/static, nhưng **chưa an toàn để deploy** cho đến khi QA áp dụng migration và test đầu-cuối.

Migration additive đã chuẩn bị ở `database/migrations/20261130_checkout_idempotency.sql` và repair baseline. Với QA/fresh database, chạy schema baseline rồi áp dụng migration QA riêng. Nó không tự được chạy. Backend health check đã thêm bảng này vào required tables, nên bản code mới sẽ báo DB unhealthy nếu deploy trước migration. Không áp dụng vào production trong lượt này.

Có runner giới hạn QA: `backend/scripts/apply-checkout-idempotency-qa.js`; runner từ chối kết nối trừ khi tên database kết thúc bằng `_qa` hoặc `-qa` và biến xác nhận `CHECKOUT_IDEMPOTENCY_QA_CONFIRMED=YES` được đặt. Sau khi cấu hình biến kết nối trỏ tới DB QA riêng, trên PowerShell chạy:

```powershell
$env:CHECKOUT_IDEMPOTENCY_QA_CONFIRMED = "YES"
npm --prefix backend run db:migrate-checkout-idempotency:qa
Remove-Item Env:CHECKOUT_IDEMPOTENCY_QA_CONFIRMED
```

Runner xác minh database thực tế và unique index sau khi chạy. Không dùng runner hoặc biến xác nhận này với production.

QA cần dựng một TiDB/MySQL-compatible database tách biệt tên rõ `_qa`, một Render QA service và một Pages preview/config trỏ riêng sang API QA. Chạy migration vào DB QA trước khi start service. Tạo customer/admin giả lập, payment sandbox/webhook, email/OTP test, OAuth QA redirect và R2 bucket QA; điền secrets tại dashboard/secret manager, không gửi qua chat. Kiểm thử cùng key/same payload (đồng thời và retry sau khi cố tình ngắt response), cùng key/different payload (409), hai customer mua đơn vị stock cuối (chỉ một thành công), vượt stock, rollback, voucher song song, callback lặp và thao tác giỏ hai tab. Lưu kiểm chứng từ DB QA rồi mới chuẩn bị kế hoạch production migration/deploy riêng.

Không có source map/real DB credentials QA nên các bước trên vẫn **BLOCKED**. TiDB production data không bị thay đổi; không deploy/restart service.

## Bổ sung audit QA cuối — 30-11-2026

### Môi trường QA

- Đã xem tên file, key env, metadata và quét mẫu tự động trên file restore đang track; không mở thủ công/in nội dung dump hoặc xuất giá trị secret. Repo có root `.env` và `backend/.env` bị ignore. Root `.env` có DB config nhưng DB name không có hậu tố QA và host không được nhận diện là QA; process không có `QA_*`/`CHECKOUT_IDEMPOTENCY_QA_CONFIRMED`. Vì vậy không kết nối, không chạy migration và không chạy transaction test. Không xác minh được database QA cũ, backup/restore, hay tài khoản test.
- Các file dump cục bộ chưa được đọc/import vì provenance không rõ. Có thể dùng runner QA sau khi người quản lý xác nhận endpoint/database riêng và tự cấu hình biến trong shell/secret manager; runner từ chối database không có `_qa`/`-qa`.

### Rà soát concurrency và migration tĩnh

- Claim idempotency nằm trong cùng DB transaction với order/payment/inventory; unique index theo `(actor_scope, idempotency_key)` là cơ chế phối hợp giữa process/instance, không dựa vào biến RAM. Request lặp cùng payload đọc kết quả commit; khác payload trả 409. Rollback trước commit sẽ rollback cả claim và side effects. Kiểm tra này là source review và được hỗ trợ bởi unit test; **chưa** được xác minh qua hai connection TiDB thật.
- Checkout khóa dòng sản phẩm/variant và voucher trong transaction; giảm stock có điều kiện và phải ảnh hưởng đúng một dòng, nếu không thì ném lỗi để rollback. Voucher increment cũng có điều kiện giới hạn lượt. Đây là bảo vệ ở code/SQL; race giữa khách hàng, lock wait/deadlock, rollback thực tế và retry trên TiDB vẫn **CHƯA KIỂM THỬ**.
- Pool là singleton theo process, khởi tạo lười, lấy connection riêng cho transaction và release trong `finally`; không thấy bộ nhớ RAM làm nguồn chuẩn cho idempotency. Cache client chỉ lưu public GET catalog, không lưu request có auth/private endpoint. Không tìm thấy lỗi concurrency mới từ static review, nhưng không tuyên bố đã pass integration.
- Migration additive, không đổi schema/order hiện có. TiDB docs hiện liệt kê `ascii`/`ascii_bin`, `AUTO_INCREMENT`, unique index và `CREATE TABLE`; xem [CREATE TABLE](https://docs.pingcap.com/tidb/stable/sql-statement-create-table/), [character set/collation](https://docs.pingcap.com/tidbcloud/character-set-and-collation/) và [AUTO_INCREMENT uniqueness](https://docs.pingcap.com/tidbcloud/auto-increment/). Migration chạy lặp an toàn khi schema đúng; nếu bảng tồn tại nhưng sai cấu trúc, runner kiểm tra cột/index và dừng.
- Backend/frontend cũ-mới không tương thích trong thời gian rollout: backend mới yêu cầu key, backend cũ chưa cho custom header qua CORS. Cần maintenance checkout hoặc release chuyển tiếp có QA; không rollout lệch phiên bản.

### Tình trạng kiểm thử

- Regression cục bộ vừa chạy: `npm test` 164/164 PASS; frontend song song 2 worker 32/32 PASS; backend lint PASS; hai `npm audit` đều 0 vulnerabilities; diff checks PASS.
- TiDB QA migration, idempotency 2/5/10/20 requests, retry lost response/restart, isolation actor, order/stock/voucher concurrency, rollback, payment sandbox/webhook, CRUD/auth/OTP/OAuth/R2: **CHƯA KIỂM THỬ / BLOCKED**. Số order, stock trước/sau, voucher count và rollback thực tế đều N/A vì không có lượt QA.
- Các kết quả local không chứng minh behavior đa connection/distributed. Không chạy production hay thực hiện giao dịch tiền thật.

### Git: phát hiện và xử lý dữ liệu nhạy cảm

- Phát hiện `database/restore_tidb_data.sql` được track trong Git và chứa dữ liệu nhận diện user cùng password hash. Đã bỏ file khỏi index, giữ bản file cục bộ và để `*.sql` bị ignore. Không đọc/in giá trị cá nhân hoặc secret.
- Lịch sử Git hiện tại vẫn có các commit chứa blob đó; việc bỏ ở commit mới không xóa dữ liệu khỏi remote/history/clone. Không tự chạy history rewrite/force-push; cần chủ repo phối hợp scrub history và rà soát quyền truy cập. Scan dấu vết văn bản không thấy PEM private key hay URL DB có user/password; đây không phải bảo đảm tuyệt đối.
- Credential TiDB rotation được tạm bỏ qua theo chỉ đạo người dùng. Production và `nl-store-1` không bị thay đổi; không deploy.

### Cần người dùng hỗ trợ

1. Xác nhận endpoint/database QA hiện có hoặc tự tạo một DB riêng tên `_qa`; không gửi password/token qua chat. Cấu hình DB QA trong shell/secret manager QA, dùng SSL và quyền DDL/app tách biệt nếu có thể.
2. Xác nhận dữ liệu DB QA có thể ghi và có thể reset/restore trước khi chạy các ca tạo/hủy đơn. Nếu dùng dump cũ, kiểm tra nguồn và loại bỏ dữ liệu cá nhân; các dump hiện tại chưa được xác nhận là QA.
3. Tạo/đăng nhập admin và customer QA; cấu hình sandbox payment/webhook, OAuth QA, OTP email/SMS và R2 QA để chạy các bước đang BLOCKED.
4. Kiểm tra backup/restore production trong TiDB console. Sau khi QA đạt và backup được xác nhận, mình sẽ trình kế hoạch rollout để bạn duyệt trước; chưa có production action nào được thực hiện.
## Bổ sung xác minh remote, QA scripts và xử lý lộ dữ liệu — 30-11-2026

### Xác minh remote

- GitHub API ẩn danh xác nhận repository `origin` là **public**. Remote `main` `6d5c187` vẫn chứa `database/restore_tidb_data.sql` trong cây hiện tại và commit `5392c51` trong lịch sử. File từng được push lên public remote.
- Local `main` ở `00e641a`, ahead 2 so với remote. Commit xóa file khỏi index chưa được push; do đó remote chưa được làm sạch. Không có push hay deploy do mình thực hiện.
- Remote refs hiện thấy: `main`, `payment-momo-sandbox`, tag `cleanup-backup-20260724`. Trong các ref này, chỉ `main` chứa lịch sử commit dữ liệu nhạy cảm; tag và nhánh thanh toán đã kiểm tra không chứa commit đó. Branch protection chưa xác minh được. GitHub API hiện trả 0 public forks và 0 PR. Không thể xác nhận clone riêng, bản tải xuống, cache hoặc snapshot bên ngoài.
- Repo không có config deploy Cloudflare/Render trong cây đã kiểm tra. Auto-deploy là thiết lập dashboard ngoài repo nên **CHƯA XÁC MINH**. Không push local branch đang ahead vì có thể kích hoạt pipeline ngoài.

### Backup và QA bootstrap

- Có backup/dump SQL cục bộ nhưng chưa xác minh nguồn, ACL hay có phải QA. Không import.
- Repair schema hiện có `USE n_l_shop`, runner chỉ chấp nhận tên database `n_l_shop`; restore runner cũng nối database này và nạp dữ liệu trong file nhạy cảm. `database/schema.sql` có `DROP TABLE`. Cả ba đều không phù hợp để tạo `n_l_shop_qa` và chưa chạy.
- QA idempotency runner kiểm tra explicit flag + hậu tố DB, nhưng không kiểm tra cluster host, hiện instance hay SQL grant. Không dùng suffix một mình để quyết định an toàn. Cần cluster riêng, user được giới hạn quyền ở schema QA, xác minh database/current user/grants/TLS, rồi mới migration.
- Không có cấu hình QA hay credential QA trong workspace; không kết nối DB. Cần full-schema bootstrap QA riêng đã review trước khi chạy test TiDB. Hướng dẫn tạo cluster/DB/user/network/TLS và dùng dữ liệu giả nằm trong phần mới của báo cáo nghiệm thu.

### Kết quả Git data cleanup

- `database/restore_tidb_data.sql` chứa mẫu dữ liệu giống PII cùng password hash. Ở local HEAD, file đã bị bỏ khỏi index và được ignore; bản local giữ nguyên. Remote public main vẫn có file vì commit cleanup chưa push.
- Không cài `git-filter-repo`, không rewrite commit, không force-push, không chuyển repository sang private. Đây là thao tác chờ duyệt. Kế hoạch mirror backup → filter mọi refs → review SHA/ref map → bạn duyệt → push có kiểm soát → GitHub Support/clone cleanup được ghi ở báo cáo nghiệm thu.
- Nếu dữ liệu là tài khoản thật, khuyến nghị xử lý mật khẩu/session cho các tài khoản có bản ghi trong dump; chưa thực hiện bất kỳ thay đổi production nào. Không luân chuyển TiDB credential theo chỉ đạo trước.

### Trạng thái cuối lượt

- Không chạy lại test suite: mã nguồn không đổi và báo cáo trước đã ghi nhận 164/164 serial, 32/32 parallel, lint PASS, audit 0 vulnerabilities. Không có dấu hiệu hồi quy mới.
- Không migration QA/production, không backup/restore, không deploy, không tạo giao dịch tiền thật, không thay dữ liệu và không tác động `nl-store-1`.
- Việc cần bạn duyệt sau khi ref map được chuẩn bị: cho phép history rewrite và cập nhật force-with-lease có kiểm soát. Repository vẫn Public; hiện chưa rewrite hoặc push.
## Cập nhật quyết định và compatibility — 01-12-2026

- Không tạo môi trường/dịch vụ QA theo quyết định của chủ dự án. Tooling tạo TiDB/Render/Pages QA và cấu hình Pages riêng theo preview đã được gỡ khỏi cây làm việc để giữ phạm vi đơn giản.
- Migration idempotency là `CREATE TABLE IF NOT EXISTS` với unique key, không có thao tác sửa/xóa dữ liệu cũ. Tuy nhiên chưa chạy trên TiDB thật, nên chưa chứng minh được tính tương thích dialect hoặc trạng thái/index trên `n_l_shop`.
- Đã thêm feature flag `CHECKOUT_IDEMPOTENCY_ENABLED`, mặc định false. Khi false, health không yêu cầu bảng mới, checkout/customer-order nhận request cũ không có header và không truy cập bảng idempotency. Khi true, bảng trở thành required trong health và idempotency enforcement được bật. Giữ cờ false; migration chưa triển khai.
- API mới vẫn cho phép header `Idempotency-Key` trong CORS, do đó thứ tự an toàn là backend mới với flag tắt trước, xác minh health, rồi frontend cùng commit. Test mocked cover request cũ và có header; không test write-path production.
- Test local/mock cuối: `npm test` 167/167 PASS (backend 135, frontend 32); Playwright frontend chạy song song 32/32 PASS; lint PASS. Test chỉ mô phỏng backend và dùng static server cục bộ, không kiểm chứng transaction/locks trên TiDB.
- Backup audit chỉ xác minh file cục bộ tồn tại/hash/kích thước và loại câu lệnh: `n_l_shop.sql` 80,929 byte, `fashion_shop_backup.sql` 162,952 byte, mỗi file có 17 bảng và có 17 `DROP TABLE`. Chúng bị Git ignore; không chạy restore. Không có bằng chứng đây là backup hiện hành từ TiDB hoặc đã restore thử; schema hiện tại yêu cầu 23 bảng.
- Working tree sau thay đổi đang được chuẩn bị commit; branch local có 6 commit chưa push trước commit tương thích mới. File restore đã rời local Git tree nhưng remote vẫn chưa được cập nhật.
- Không tạo/tác động database, credential, thanh toán, tài khoản, Render hay Pages production; không push hoặc rewrite history. GitHub vẫn Public; remote vẫn có dump hiện hành/lịch sử cho tới khi cleanup được push, và history scrub cần xác nhận riêng.
