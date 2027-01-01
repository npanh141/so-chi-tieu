# Sổ chi tiêu

App ghi thu chi cho một người dùng, chạy trên điện thoại, đồng bộ với Google Sheet. Mất mạng vẫn ghi được. Đơn vị: nghìn đồng, tính từ 1/1/2027.

Repo này không chứa dữ liệu hay link kết nối. **Đừng commit link `…/exec?token=…` vào đây.**

## Cài đặt một lần

0. Bật trang web: **Settings → Pages**, Source **Deploy from a branch**, chọn **main** và **/ (root)**, bấm **Save**. Sau vài phút app có ở <https://npanh141.github.io/so-chi-tieu/>.
1. Mở file Google Sheet chi tiêu, vào **Extensions → Apps Script**, dán toàn bộ [`apps-script/Code.gs`](apps-script/Code.gs), lưu.
2. Chọn hàm **khoiTao**, bấm **Run**, cấp quyền. Script thêm ba trang **Giao dịch**, **Tổng hợp**, **Mục**; các trang cũ giữ nguyên. Chép token trong Execution log.
3. **Deploy → New deployment → Web app**. Execute as: **Me**. Who has access: **Anyone** (không có token thì bị từ chối). Chép địa chỉ `/exec`.
4. Trên điện thoại, mở trang của repo này, thêm vào màn hình chính, mở app **từ màn hình chính**, vào **Cài đặt**, dán `địa-chỉ/exec?token=token` rồi bấm **Kết nối**. Ai có link này đều đọc và ghi được sổ, đừng gửi cho người khác.

## Dùng với Sheet

- **Giao dịch**: mỗi khoản một dòng. Loại là `Chi`, `Thu` hoặc `Chuyển` (ví → ví, gồm đổi tiền và nạp/rút chứng khoán). Gõ tay thêm dòng được; không đổi thứ tự cột.
- **Chốt** (cũng là một loại dòng trong Giao dịch): số dư của một ví đầu ngày đó; số dư hiện có được tính lại từ mốc này. Từ 2028, lần đầu mở app trong năm, app hỏi số dư chứng khoán ngày 1/1 rồi ghi một dòng Chốt cho ví Chứng khoán. App tính luôn lợi nhuận năm vừa qua = số dư mới − số dư đầu năm trước − tiền nạp ròng. Muốn sửa thì chạm vào dòng đó trong Sổ.
- **Tổng hợp**: số dư từng ví, thu chi theo tháng và theo mục, lợi nhuận chứng khoán từng năm. Đổi năm ở ô B1. Số dư đầu kỳ của Bank và Cash nối với trang `1-26`; Chứng khoán bắt đầu từ 0. Ví Tiết kiệm cũng bắt đầu từ 0: gõ số dư hiện có (nghìn đồng) vào ô Đầu kỳ của dòng Tiết kiệm. Chuyển tiền giữa Bank và Tiết kiệm là loại Chuyển, không tính vào thu chi.
- **Mục**: danh sách mục hiện trong app. Sửa ở đây, rồi vào **Cài đặt** bấm **Đồng bộ**. Dòng dạng `Lương từ tháng/năm: số tiền` (ở cột Chi hoặc Thu) là mức lương để tính phần trăm trong Sổ, không phải một mục. Khi lương đổi thì thêm một dòng mới và giữ dòng cũ, để các tháng trước vẫn tính theo lương cũ.
- Một khoản sửa ở cả hai nơi thì bản sửa trên app chưa gửi sẽ ghi đè bản trên Sheet.

## Khi sửa mã

- Sửa app: tăng `VERSION` trong `sw.js`.
- Sửa `Code.gs`: dán lại, rồi **Deploy → Manage deployments → Edit → New version** để giữ nguyên địa chỉ.
- Lộ link: chạy hàm **doiMaBiMat**, dán link mới vào app.
