# MediFact

한국어 건강 기사에서 검증할 만한 주장을 찾고, 해당 문장이 본문의 어디에 나오는지 확인하는 웹앱입니다. 기사 본문을 붙여 넣으면 규칙 기반 추출기가 최대 세 개의 후보를 표시합니다. 짧은 주장은 한 문장으로 직접 입력할 수 있습니다.

결과 예시에서는 같은 가상 자료를 쉬운 설명과 자세한 설명으로 읽고, 출처가 담긴 요약 카드를 저장하거나 복사할 수 있습니다. 이 버전은 외부 AI 키 없이 실행됩니다. 실제 문헌 검색과 의학적 판정은 제공 범위 밖입니다.

## 로컬 실행

Docker Compose, Node.js 24.19.0, npm 11.17.0을 사용합니다. 저장소 루트에서 API를 시작하고 프런트엔드 개발 서버를 실행하세요.

```sh
docker compose up --build -d --wait
cd frontend
npm ci --ignore-scripts --no-audit --no-fund
npm run dev
```

브라우저에서 [MediFact](http://127.0.0.1:5173)를 엽니다. [API 문서](http://127.0.0.1:8000/docs)에서 요청과 응답 형식을 확인할 수 있습니다. 입력과 결과는 서버의 SQLite에 최대 1시간 보관됩니다. 프런트엔드는 `Ctrl+C`로, API는 저장소 루트에서 `docker compose down`으로 종료합니다.

## 테스트

백엔드는 Python 3.12 이상에서 실행합니다. 가상환경을 활성화한 뒤 저장소 루트에서 다음 명령을 실행하세요.

```sh
python -m pip install -r backend/requirements-dev.lock
python -m pip install --no-deps -e ./backend
python -m pytest backend
```

`frontend` 디렉터리에서는 `npm test`로 화면 테스트를, `npm run build`로 타입 검사와 배포용 빌드를 실행합니다. 백엔드가 기본 포트에서 실행 중이면 `npx playwright install chromium`과 `npm run test:e2e`로 브라우저 테스트도 실행할 수 있습니다.

## 라이선스

MediFact의 자체 소스 코드와 이 문서는 GNU Affero General Public License 버전 3(`AGPL-3.0-only`)으로 배포합니다. 외부 의존성에는 각 패키지의 라이선스가 적용됩니다. [라이선스 전문](LICENSE)
