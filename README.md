# TransPeek

Extension Chrome (Manifest V3) để dịch nhanh văn bản đang bôi đen.

## Cài đặt (unpacked)

1. Mở `chrome://extensions`, bật **Developer mode**.
2. Bấm **Load unpacked**, chọn thư mục `TransPeek`.
3. Ghim icon lên thanh Extension nếu muốn.
4. Các tab đã mở trước khi cài cần reload để content script chạy.

## Cài Groq API key (bắt buộc)

1. Vào [console.groq.com](https://console.groq.com), đăng nhập, mở **API Keys** → **Create API Key**.
2. Copy key (`gsk_...`).
3. Mở popup TransPeek, bấm **API key** ở góc dưới, dán key, bấm **Lưu**. Key lưu trong `chrome.storage.sync`.

## Cách dùng

- Bôi đen từ, cụm từ hoặc câu: một icon nhỏ hiện bên dưới vùng chọn. Bấm vào để mở popup dịch.
- Hoặc nhấn **Shift 2 lần liên tiếp** (trong 0,4 giây) khi đang bôi đen.
- Bấm icon trên thanh Extension: popup có sẵn chữ đang bôi đen, hoặc nhập tay để dịch.
- `Esc` hoặc bấm ra ngoài để đóng popup.
- Đổi ngôn ngữ đích ngay trong popup; lựa chọn được lưu và đồng bộ giữa popup trên trang và popup toolbar.

## Logic dịch

- `background.js` gọi Groq (`api.groq.com/openai/v1/chat/completions`, model `openai/gpt-oss-20b`) qua API key người dùng tự tạo (free tier). Tự nhận diện 2 trường hợp:
  - **Câu/cụm từ** (có khoảng trắng): dịch sát nghĩa nhất, phổ biến nhất. Nếu câu gốc đa nghĩa thật sự, liệt kê thêm các bản dịch khác trong khối "Nghĩa khác".
  - **Từ đơn** (không khoảng trắng, ≤ 40 ký tự): liệt kê tối đa 5 nghĩa phổ biến nhất, mỗi nghĩa có từ loại, ví dụ minh hoạ; nếu các nghĩa đó phát âm khác nhau (IPA khác) thì hiện IPA + icon loa riêng cho từng nghĩa, nếu phát âm giống nhau thì chỉ hiện 1 IPA chung ở đầu. Kèm khối "Cụm từ phổ biến" (collocation/phrasal verb) nếu có.
- Văn bản bôi đen được gửi tới Groq để dịch. Ô password bị bỏ qua.
- Giới hạn 5000 ký tự mỗi lần dịch.
- UI trên trang nằm trong Shadow DOM nên không bị CSS của trang làm hỏng.
- Không hoạt động trên các trang `chrome://`, Chrome Web Store và PDF viewer mặc định.
