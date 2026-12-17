import type { MetadataRoute } from "next";

// 폰 홈 화면에 앱으로 설치할 때 브라우저가 읽는 정보.
// 이 파일이 없으면 크롬이 '설치할 수 없음'이라 하고 바로가기만 만들어 준다.
// 조건: 이름, 192px·512px 아이콘, 시작 주소, display 가 standalone 계열.
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "J's Smart Farm",
    short_name: "Smart Farm",
    description: "식물 급수 기록",
    lang: "ko",
    start_url: "/",
    scope: "/",
    display: "standalone",
    // 켜질 때 바탕은 종이색, 위쪽 상태 줄은 머리 줄 색과 같게.
    background_color: "#f4eddc",
    theme_color: "#e8dec6",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
