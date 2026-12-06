# Bảng size tham khảo cho sản phẩm đang bán

Các tệp CSV này dùng công cụ **Quản trị → Bảng kích thước → Tạo bảng kích thước → Nhập Excel / CSV**. Sau khi nhập, lưu bảng để bật áp dụng. Đặt phạm vi là **Sản phẩm**, chọn ID, giới tính và loại số đo **Số đo cơ thể**.

| CSV | Sản phẩm production | ID | Giới tính | Ghi chú |
| --- | --- | ---: | --- | --- |
| `ao-thun-nam-basic.csv` | Áo thun nam basic | 1 | Nam | Chỉ gồm S–XL vì đó là các size đang có biến thể. |
| `ao-so-mi-nu-cong-so.csv` | Áo sơ mi nữ công sở | 2 | Nữ | Chỉ gồm S–XL vì đó là các size đang có biến thể. |
| `ao-hoodie-cao-cap.csv` | Áo hoodie cao cấp | 8 | Nam | Chỉ gồm S và M vì đó là các size đang có biến thể. |

Các giá trị là bảng tham khảo bạn cung cấp; chúng chưa được xác minh theo thông số đo thực tế của từng lô hàng. Chỉ các khoảng số đo cơ thể trong CSV được dùng để tư vấn tự động. Size trong kho vẫn được kiểm tra trực tiếp trước khi đề xuất.

Chưa tạo bảng cho **Quần jean nam** vì biến thể production hiện là S/M/L/XL trong khi bảng tham khảo dùng size 28–34; tự quy đổi sẽ là đoán. Chưa tạo bảng đồng hồ vì cần thêm số đo cổ tay vào hồ sơ size và xác định sản phẩm/biến thể phù hợp với mẫu nam hay nữ trước khi bật tư vấn tự động.
