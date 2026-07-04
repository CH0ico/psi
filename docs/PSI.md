## PSI

### 环境搭建

#### 初始虚拟环境

```
unzip adaptive-psi-platform.zip
cd adaptive-psi-platform

python3 -m venv .venv
source .venv/bin/activate
pip install -e .[dev]
```

#### 拉取 VOLE-PSI 和 APSI

```
bash scripts/fetch_deps.sh
```

编译 volepsi

```
bash scripts/build_volepsi.sh
```

安装 vcpkg

```
cd ..
git clone https://github.com/microsoft/vcpkg.git
cd vcpkg
./bootstrap-vcpkg.sh
cd ../adaptive-psi-platform
```



编译 apsi

```
bash scripts/build_apsi_with_vcpkg.sh ../vcpkg x64-linux
```



#### 环境变量

```
export VOLEPSI_FRONTEND="$(find "$PWD/third_party/volepsi/out/build" \
  -type f \
  -perm -111 \
  -name frontend \
  -print \
  | head -n 1)"
```

```
export APSI_SENDER="$(find "$PWD/third_party/APSI/build" -type f -perm -111 \( -name sender_cli -o -name sender \) | head -n 1)"
export APSI_RECEIVER="$(find "$PWD/third_party/APSI/build" -type f -perm -111 \( -name receiver_cli -o -name receiver \) | head -n 1)"

echo "$APSI_SENDER"
echo "$APSI_RECEIVER"

"$APSI_SENDER" --help
"$APSI_RECEIVER" --help
```

环境变量永久生效：

```
cat >> ~/.bashrc <<EOF
export VOLEPSI_FRONTEND="$VOLEPSI_FRONTEND"
export APSI_SENDER="$APSI_SENDER"
export APSI_RECEIVER="$APSI_RECEIVER"
EOF

source ~/.bashrc
```



### VOLE-PSI

```
cd ~/private_set/adaptive-psi-platform

cp runs/party_a.set runs/party_a.csv
cp runs/party_b.set runs/party_b.csv
```



#### party A (sender)

```
adaptive-psi run runs/party_a.csv \
  --engine volepsi \
  --mode balanced \
  --role sender \
  --host 127.0.0.1 \
  --port 9000 \
  --peer-count "$(wc -l < runs/party_b.csv)" \
  --threads 4 \
  --out runs/party_a_volepsi.csv \
  --report runs/party_a_volepsi_report.md \
  --json-report runs/party_a_volepsi_report.json
```

#### party B (receiver)

```
adaptive-psi run runs/party_b.csv \
  --engine volepsi \
  --mode balanced \
  --role receiver \
  --host 127.0.0.1 \
  --port 9000 \
  --peer-count "$(wc -l < runs/party_a.csv)" \
  --threads 4 \
  --out runs/party_b_volepsi.csv \
  --report runs/party_b_volepsi_report.md \
  --json-report runs/party_b_volepsi_report.json
```



### APSI

```
python scripts/make_demo_data.py
```

```
adaptive-psi normalize examples/left.csv   --key-col num   --out runs/party_a.set
```

```
adaptive-psi normalize examples/right.csv   --key-col num   --out runs/party_b.set
```

#### sender

```
adaptive-psi run runs/party_a.set \
  --engine apsi \
  --mode unbalanced \
  --role sender \
  --host 127.0.0.1 \
  --port 1212 \
  --peer-count "$(wc -l < runs/party_b.set)" \
  --threads 4 \
  --out runs/party_a_apsi_sender.log \
  --report runs/party_a_apsi_report.md \
  --json-report runs/party_a_apsi_report.json
```

#### Receiver

```
adaptive-psi run runs/party_b.set \
  --engine apsi \
  --mode unbalanced \
  --role receiver \
  --host 127.0.0.1 \
  --port 1212 \
  --peer-count "$(wc -l < runs/party_a.set)" \
  --threads 4 \
  --out runs/party_b_apsi_intersection.out \
  --report runs/party_b_apsi_report.md \
  --json-report runs/party_b_apsi_report.json
```