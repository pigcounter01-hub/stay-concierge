#!/usr/bin/env bash
# Stay Concierge DB 수동 백업 (pg_dump 압축 형식 + 체크섬 + 읽힘 검증).
# 사용법: DATABASE_URL='postgresql://...' ./scripts/backup-db.sh <출력폴더>
# 연결 문자열은 환경변수로만 받고 출력하지 않는다. 절차는 docs/backup-restore.md.
set -euo pipefail

out_dir="${1:-}"
if [ -z "$out_dir" ]; then
  echo "사용법: DATABASE_URL='postgresql://...' $0 <출력폴더>" >&2
  exit 1
fi
if [ -z "${DATABASE_URL:-}" ]; then
  echo "DATABASE_URL 환경변수가 없습니다. Supabase 대시보드의 연결 문자열을 환경변수로 넘기세요." >&2
  exit 1
fi
for tool in pg_dump pg_restore sha256sum; do
  if ! command -v "$tool" >/dev/null 2>&1; then
    echo "$tool 이(가) 없습니다. PostgreSQL 클라이언트를 설치하세요." >&2
    exit 1
  fi
done

mkdir -p "$out_dir"
stamp="$(date +%Y%m%d-%H%M%S)"
dump_file="$out_dir/stay-concierge-$stamp.dump"
if [ -e "$dump_file" ]; then
  echo "이미 있는 파일이라 덮어쓰지 않습니다: $dump_file" >&2
  exit 1
fi

# 실패하면 반쪽짜리 덤프를 남기지 않는다.
trap 'rm -f "$dump_file"' ERR
pg_dump --format=custom --no-owner --no-privileges \
  --file="$dump_file" "$DATABASE_URL"

# 덤프가 실제로 읽히는지 목차 조회로 검증한다.
pg_restore --list "$dump_file" >/dev/null

(cd "$out_dir" && sha256sum "stay-concierge-$stamp.dump" \
  > "stay-concierge-$stamp.dump.sha256")

trap - ERR
echo "백업 완료: $dump_file"
echo "체크섬: $dump_file.sha256"
echo "주의: 개인정보가 든 파일입니다. 암호화된 보관소에 두고 Git에 커밋하지 마세요."
