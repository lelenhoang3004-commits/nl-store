const PRIVACY_LAW_URL = "https://vanban.chinhphu.vn/?docid=214590&pageid=27160";
const CONSUMER_LAW_URL = "https://vanban.chinhphu.vn/?classid=2629&docid=217232&pageid=27160";

export function createCustomerPoliciesPage() {
  return `
    <section class="customer-section customer-policies-page">
      <div class="customer-container customer-page-shell">
        <header class="policies-hero">
          <span class="policies-eyebrow"><i class="fa-solid fa-headset" aria-hidden="true"></i> HỖ TRỢ KHÁCH HÀNG</span>
          <h1>Thông tin mua sắm &amp; hỗ trợ</h1>
          <p>Tra cứu chính sách bảo mật, đặt hàng, đổi trả, hướng dẫn chọn size, phí vận chuyển và kênh liên hệ chính thức của N&amp;L Store.</p>
          <small>Cập nhật lần cuối: 03/12/2026</small>
        </header>

        <nav class="policies-index" aria-label="Danh mục chính sách">
          <a href="#privacy"><span>01</span><strong>Chính sách bảo mật</strong><i class="fa-solid fa-arrow-down" aria-hidden="true"></i></a>
          <a href="#terms"><span>02</span><strong>Điều khoản sử dụng</strong><i class="fa-solid fa-arrow-down" aria-hidden="true"></i></a>
          <a href="#returns"><span>03</span><strong>Chính sách đổi trả</strong><i class="fa-solid fa-arrow-down" aria-hidden="true"></i></a>
          <a href="#size-guide"><span>04</span><strong>Hướng dẫn chọn size</strong><i class="fa-solid fa-arrow-down" aria-hidden="true"></i></a>
          <a href="#shipping"><span>05</span><strong>Vận chuyển</strong><i class="fa-solid fa-arrow-down" aria-hidden="true"></i></a>
          <a href="#contact"><span>06</span><strong>Liên hệ</strong><i class="fa-solid fa-arrow-down" aria-hidden="true"></i></a>
        </nav>

        <section class="policy-document" id="privacy" aria-labelledby="policy-privacy-title">
          <header class="policy-document-heading">
            <span class="policy-document-number">01</span>
            <div><small>THÔNG TIN CÁ NHÂN</small><h2 id="policy-privacy-title">Chính sách bảo mật</h2></div>
          </header>
          <p class="policy-lead">N&amp;L Store chỉ sử dụng thông tin cần thiết để vận hành tài khoản, xử lý đơn hàng và hỗ trợ khách hàng. Chúng tôi không bán dữ liệu cá nhân của khách hàng.</p>

          <h3>Thông tin chúng tôi tiếp nhận</h3>
          <ul>
            <li><strong>Thông tin tài khoản:</strong> họ tên, email, số điện thoại, địa chỉ nhận hàng và thông tin hồ sơ do khách hàng cung cấp.</li>
            <li><strong>Thông tin giao dịch:</strong> sản phẩm trong giỏ hàng, nội dung đơn hàng, địa chỉ giao nhận, phương thức và trạng thái thanh toán, mã giao dịch do đối tác cung cấp.</li>
            <li><strong>Thông tin khách hàng chủ động gửi:</strong> nội dung liên hệ, đăng ký nhận tin, đánh giá sản phẩm và thông tin cần thiết để xử lý yêu cầu hỗ trợ.</li>
            <li><strong>Thông tin đăng nhập liên kết:</strong> nếu khách hàng chọn đăng nhập qua dịch vụ bên ngoài, chúng tôi nhận các trường hồ sơ mà khách hàng cho phép dịch vụ đó chia sẻ.</li>
            <li><strong>Dữ liệu kỹ thuật cần thiết:</strong> thông tin phiên truy cập và nhật ký kỹ thuật phục vụ vận hành, bảo vệ tài khoản và khắc phục lỗi.</li>
          </ul>

          <h3>Mục đích sử dụng</h3>
          <p>Thông tin được dùng để tạo và bảo vệ tài khoản; xác nhận, thanh toán, giao và hỗ trợ đơn hàng; xử lý đổi trả, khiếu nại; gửi thông báo liên quan đến giao dịch; duy trì an toàn hệ thống; và thực hiện nghĩa vụ theo quy định pháp luật. Email tiếp thị chỉ được gửi khi khách hàng đăng ký nhận tin và có thể yêu cầu ngừng nhận bất cứ lúc nào.</p>

          <h3>Chia sẻ và lưu trữ</h3>
          <p>Chúng tôi chỉ cung cấp phần thông tin cần thiết cho nhân sự được phân quyền và các đơn vị tham gia xử lý thanh toán, giao hàng, đăng nhập hoặc vận hành hạ tầng khi cần để hoàn thành dịch vụ. Thông tin có thể được cung cấp cho cơ quan có thẩm quyền khi pháp luật yêu cầu. Dữ liệu được lưu trong thời gian cần thiết cho mục đích đã nêu, giải quyết tranh chấp và đáp ứng nghĩa vụ lưu trữ. Một số nhà cung cấp dịch vụ có thể xử lý dữ liệu tại quốc gia khác; việc này được thực hiện theo yêu cầu pháp luật hiện hành.</p>
          <p>Website dùng bộ nhớ của trình duyệt để duy trì phiên đăng nhập và trải nghiệm giỏ hàng. Không gửi mật khẩu, mã OTP hoặc thông tin bảo mật thẻ qua email hay tin nhắn cho nhân viên N&amp;L Store.</p>

          <h3>Quyền của khách hàng</h3>
          <p>Khách hàng có thể yêu cầu xem, sửa hoặc cập nhật thông tin; rút lại sự đồng ý; yêu cầu xóa, hạn chế hoặc phản đối việc xử lý dữ liệu trong phạm vi pháp luật cho phép; và gửi khiếu nại về việc bảo vệ dữ liệu cá nhân. Một số thông tin giao dịch có thể vẫn phải được lưu theo thời hạn pháp luật quy định. Gửi yêu cầu đến <a href="mailto:contactwork.ad@gmail.com">contactwork.ad@gmail.com</a> hoặc gọi <a href="tel:+84793244405">+84 793 244 405</a>; vui lòng cung cấp email/số điện thoại tài khoản để chúng tôi xác minh yêu cầu.</p>
          <p class="policy-law-reference">Chính sách này được áp dụng cùng các quyền và nghĩa vụ theo <a href="${PRIVACY_LAW_URL}" target="_blank" rel="noopener noreferrer">Luật Bảo vệ dữ liệu cá nhân số 91/2025/QH15</a>.</p>
        </section>

        <section class="policy-document" id="terms" aria-labelledby="policy-terms-title">
          <header class="policy-document-heading">
            <span class="policy-document-number">02</span>
            <div><small>MUA SẮM TẠI N&amp;L STORE</small><h2 id="policy-terms-title">Điều khoản sử dụng</h2></div>
          </header>
          <p class="policy-lead">Khi tạo tài khoản, gửi đơn hàng hoặc sử dụng website, khách hàng đồng ý tuân thủ các điều khoản dưới đây và các chính sách được liên kết trên trang này.</p>

          <h3>Tài khoản và thông tin đặt hàng</h3>
          <p>Khách hàng cần cung cấp thông tin liên hệ, địa chỉ nhận hàng và thông tin cần thiết khác một cách chính xác, cập nhật kịp thời khi có thay đổi, đồng thời bảo vệ thông tin đăng nhập của mình. Nếu phát hiện sử dụng tài khoản trái phép, hãy liên hệ N&amp;L Store ngay.</p>

          <h3>Sản phẩm, giá và khuyến mại</h3>
          <p>N&amp;L Store cố gắng thể hiện chính xác mô tả, hình ảnh, màu sắc, kích thước, giá và tình trạng hàng. Màu hiển thị có thể khác nhẹ tùy màn hình. Giá, ưu đãi, phí giao hàng và tổng thanh toán được thể hiện tại bước đặt hàng trước khi khách xác nhận. Hàng khuyến mại áp dụng theo điều kiện và thời hạn được ghi rõ trên chương trình.</p>

          <h3>Đặt hàng, thanh toán và giao nhận</h3>
          <p>Sau khi gửi đơn, khách hàng nên lưu lại mã đơn và kiểm tra xác nhận đơn hàng. Nếu sản phẩm hết hàng hoặc thông tin đơn cần được làm rõ, N&amp;L Store sẽ liên hệ khách để thống nhất phương án; khoản tiền đã thu cho phần hàng không thể cung cấp sẽ được hoàn theo Chính sách đổi trả. Khách hàng có thể yêu cầu sửa hoặc hủy đơn sớm nhất có thể qua các kênh hỗ trợ; khả năng xử lý phụ thuộc vào tình trạng đóng gói và bàn giao vận chuyển.</p>
          <p>Khách chọn trong các phương thức đang hiển thị ở bước thanh toán. Phí và thời gian giao dự kiến được thông báo theo địa chỉ, sản phẩm và đơn vị vận chuyển; thời gian thực tế có thể thay đổi do đơn vị vận chuyển, thời tiết hoặc sự kiện ngoài khả năng kiểm soát. Khách hàng cần kiểm tra tình trạng kiện hàng khi nhận và liên hệ sớm nếu có dấu hiệu thiếu, nhầm hoặc hư hỏng.</p>

          <h3>Sử dụng website và xử lý khiếu nại</h3>
          <p>Không sử dụng website để gian lận, gây gián đoạn hệ thống, xâm phạm quyền của người khác hoặc đăng tải nội dung trái pháp luật. Nội dung, hình ảnh và dấu hiệu nhận diện thuộc N&amp;L Store hoặc bên cấp quyền, không được sử dụng lại cho mục đích thương mại khi chưa được đồng ý.</p>
          <p>Khách hàng có thể liên hệ N&amp;L Store để được giải đáp và thương lượng khi có vấn đề về giao dịch. Nếu không giải quyết được bằng thương lượng, các bên có thể yêu cầu cơ quan có thẩm quyền tại Việt Nam xử lý theo quy định pháp luật. Không điều khoản nào trong trang này nhằm loại trừ quyền hợp pháp của người tiêu dùng.</p>
          <p class="policy-law-reference">Tham khảo <a href="${CONSUMER_LAW_URL}" target="_blank" rel="noopener noreferrer">Luật Bảo vệ quyền lợi người tiêu dùng (Văn bản hợp nhất số 47/VBHN-VPQH)</a>.</p>
        </section>

        <section class="policy-document" id="returns" aria-labelledby="policy-returns-title">
          <header class="policy-document-heading">
            <span class="policy-document-number">03</span>
            <div><small>ĐỔI HÀNG VÀ HOÀN TIỀN</small><h2 id="policy-returns-title">Chính sách đổi trả</h2></div>
          </header>
          <p class="policy-lead">Khách hàng có thể yêu cầu đổi kích thước/mẫu hoặc trả hàng theo chính sách của shop trong vòng <strong>07 ngày theo lịch</strong> kể từ ngày đơn hàng được xác nhận giao thành công. Với sản phẩm lỗi hoặc không đúng cam kết, các quyền theo pháp luật của khách hàng vẫn được bảo đảm và không bị giới hạn bởi mốc này.</p>

          <h3>Trường hợp được hỗ trợ</h3>
          <ul>
            <li>Sản phẩm bị lỗi, hư hỏng trước khi nhận, giao nhầm mẫu/màu/kích thước hoặc thiếu hàng so với đơn.</li>
            <li>Khách muốn đổi kích thước hoặc mẫu: sản phẩm còn mới, chưa mặc/giặt/chỉnh sửa, còn nguyên nhãn và phụ kiện đi kèm; sản phẩm thay thế tùy tình trạng tồn kho.</li>
          </ul>

          <h3>Cách gửi yêu cầu</h3>
          <ol>
            <li>Liên hệ trong thời hạn hỗ trợ qua email hoặc số điện thoại bên dưới; cung cấp mã đơn, sản phẩm cần xử lý và lý do.</li>
            <li>Với sản phẩm giao nhầm hoặc lỗi, gửi kèm ảnh thể hiện tình trạng để shop kiểm tra nhanh. Không cần tự gửi hàng trước khi nhận hướng dẫn.</li>
            <li>Sau khi xác nhận phương án và địa chỉ nhận hàng trả, đóng gói sản phẩm an toàn và gửi theo hướng dẫn của nhân viên.</li>
          </ol>

          <h3>Phí vận chuyển và hoàn tiền</h3>
          <ul>
            <li>Nếu lỗi phát sinh từ sản phẩm hoặc shop giao sai/thiếu, N&amp;L Store chịu phí vận chuyển đổi trả và hoàn phí giao hàng ban đầu nếu đơn bị trả.</li>
            <li>Nếu khách đổi kích thước/mẫu theo nhu cầu cá nhân, khách hàng chịu phí gửi hàng về và phí giao sản phẩm thay thế; phí giao hàng ban đầu không được hoàn khi khách trả hàng do đổi ý.</li>
            <li>Nếu không còn hàng thay thế hoặc khách chọn trả hàng trong trường hợp đủ điều kiện, shop hoàn tiền sản phẩm về phương thức thanh toán ban đầu. Đơn COD được hoàn qua chuyển khoản ngân hàng sau khi xác minh thông tin người nhận.</li>
            <li>N&amp;L Store xác nhận tình trạng hàng trả trong tối đa 03 ngày làm việc kể từ khi nhận hàng và khởi tạo khoản hoàn trong tối đa 05 ngày làm việc sau khi chấp thuận. Thời gian tiền về tài khoản còn phụ thuộc ngân hàng hoặc đơn vị thanh toán.</li>
          </ul>

          <p>Sản phẩm đổi theo nhu cầu cá nhân không đủ điều kiện nếu đã qua sử dụng, giặt, chỉnh sửa, thiếu nhãn/phụ kiện hoặc hư hỏng do khách hàng. Hàng giảm giá vẫn được xử lý nếu bị lỗi hoặc giao sai; mọi hạn chế riêng (nếu có) phải được thông báo rõ trước khi khách đặt hàng. Chính sách này không giới hạn quyền khiếu nại hoặc quyền khác của khách hàng theo pháp luật.</p>
          <p class="policy-law-reference">Cần hỗ trợ đổi trả? Gọi <a href="tel:+84793244405">+84 793 244 405</a> hoặc email <a href="mailto:contactwork.ad@gmail.com">contactwork.ad@gmail.com</a>.</p>
        </section>

        <section class="policy-document" id="size-guide" aria-labelledby="policy-size-title">
          <header class="policy-document-heading">
            <span class="policy-document-number">04</span>
            <div><small>CHỌN KÍCH THƯỚC PHÙ HỢP</small><h2 id="policy-size-title">Hướng dẫn chọn size</h2></div>
          </header>
          <p class="policy-lead">Kích thước có thể khác nhau theo kiểu dáng, chất liệu và từng sản phẩm. Hãy ưu tiên tùy chọn size và bảng số đo hiển thị ngay trên trang sản phẩm.</p>
          <h3>Cách lấy số đo cơ thể khi chọn quần áo</h3>
          <p>Dùng thước dây mềm, mặc trang phục mỏng, đứng tự nhiên và giữ thước nằm ngang. Không siết chặt thước; ghi số đo bằng centimet để đối chiếu với thông tin của sản phẩm.</p>
          <div class="support-table-wrap" role="region" aria-label="Cách đo số đo cơ thể" tabindex="0">
            <table class="support-size-table">
              <thead><tr><th>Vị trí đo</th><th>Cách đo</th><th>Lưu ý</th></tr></thead>
              <tbody>
                <tr><th>Vòng ngực</th><td>Đo quanh phần đầy nhất của ngực, giữ thước song song mặt đất.</td><td>Thở bình thường, không kéo căng thước.</td></tr>
                <tr><th>Vòng eo</th><td>Đo quanh phần nhỏ nhất của thân trên, thường nằm trên rốn.</td><td>Đứng thẳng, không hóp bụng.</td></tr>
                <tr><th>Vòng hông</th><td>Đo quanh phần đầy nhất của hông và mông.</td><td>Đặt hai chân gần nhau khi đo.</td></tr>
              </tbody>
            </table>
          </div>
          <h3>Chọn size theo từng loại sản phẩm</h3>
          <ul>
            <li>Với quần áo, so sánh số đo cơ thể với bảng size riêng của sản phẩm nếu có. Không chọn chỉ dựa vào size thường mặc ở thương hiệu khác.</li>
            <li>Với phụ kiện, chọn đúng thuộc tính được ghi trên trang sản phẩm, ví dụ chiều dài dây chuyền, kích thước mặt đồng hồ hoặc kiểu gọng kính.</li>
            <li>Chỉ các lựa chọn còn hàng mới có thể thêm vào giỏ. Nếu phân vân giữa hai size hoặc không thấy bảng số đo, hãy gửi đường dẫn sản phẩm và số đo cho shop để được tư vấn trước khi đặt.</li>
          </ul>
        </section>

        <section class="policy-document" id="shipping" aria-labelledby="policy-shipping-title">
          <header class="policy-document-heading">
            <span class="policy-document-number">05</span>
            <div><small>PHÍ GIAO HÀNG VÀ THEO DÕI ĐƠN</small><h2 id="policy-shipping-title">Vận chuyển</h2></div>
          </header>
          <p class="policy-lead">Phí vận chuyển được tính trong giỏ hàng và hiển thị trước khi khách xác nhận đặt hàng.</p>
          <div class="shipping-rate-grid">
            <article><span>Đơn dưới 500.000₫</span><strong>30.000₫</strong><small>Phí giao hàng tiêu chuẩn</small></article>
            <article><span>Đơn từ 500.000₫</span><strong>Miễn phí</strong><small>Tính trên giá trị sau khi áp dụng giảm giá</small></article>
          </div>
          <h3>Thời gian giao và theo dõi</h3>
          <p>Thời gian nhận hàng tùy thuộc địa chỉ, thời điểm xác nhận đơn và đơn vị vận chuyển; website không hiển thị một số ngày giao cố định cho mọi khu vực. Sau khi đặt hàng, khách có thể xem trạng thái trong mục <a href="#orders">Đơn hàng</a>. Khi trạng thái cập nhật sang đang giao, vui lòng giữ điện thoại liên hệ để phối hợp nhận hàng.</p>
          <h3>Kiểm tra thông tin trước khi đặt</h3>
          <ul>
            <li>Nhập chính xác tên, số điện thoại và địa chỉ nhận hàng; kiểm tra lại các thông tin này trước khi xác nhận.</li>
            <li>Nếu cần sửa địa chỉ hoặc số điện thoại, hãy liên hệ shop sớm và cung cấp mã đơn. Việc thay đổi có thể không còn thực hiện được sau khi kiện hàng đã bàn giao cho đơn vị vận chuyển.</li>
            <li>Nếu kiện hàng có dấu hiệu hư hỏng, giao thiếu hoặc nhầm sản phẩm, hãy ghi nhận tình trạng và liên hệ shop để được hướng dẫn.</li>
          </ul>
        </section>

        <section class="policy-document" id="contact" aria-labelledby="policy-contact-title">
          <header class="policy-document-heading">
            <span class="policy-document-number">06</span>
            <div><small>KÊNH HỖ TRỢ CHÍNH THỨC</small><h2 id="policy-contact-title">Liên hệ N&amp;L Store</h2></div>
          </header>
          <p class="policy-lead">Liên hệ shop nếu cần tư vấn sản phẩm, hỗ trợ đơn hàng, thanh toán, đổi trả hoặc yêu cầu liên quan đến dữ liệu cá nhân.</p>
          <div class="support-contact-grid">
            <a href="tel:+84793244405"><span><i class="fa-solid fa-phone" aria-hidden="true"></i></span><small>Điện thoại</small><strong>+84 793 244 405</strong></a>
            <a href="mailto:contactwork.ad@gmail.com"><span><i class="fa-regular fa-envelope" aria-hidden="true"></i></span><small>Email</small><strong>contactwork.ad@gmail.com</strong></a>
          </div>
          <h3>Để shop hỗ trợ nhanh hơn</h3>
          <p>Khi hỏi về đơn hàng, vui lòng gửi mã đơn cùng họ tên hoặc số điện thoại đã đặt hàng. Khi cần tư vấn size, gửi đường dẫn sản phẩm và số đo phù hợp. Không gửi mật khẩu, mã OTP hoặc thông tin bảo mật thẻ.</p>
        </section>
      </div>
    </section>
  `;
}
