#!/usr/bin/env bash
# Runs one shard of the Books Go tests, from server/. The slow tests listed in
# go-test-shard-slow.txt are placed first: entry i of the list goes to shard
# (i mod N) + 1. Every other top-level test of the package then goes to the
# shards in name order, every Nth test. Tests of one feature share a name
# prefix and often a cost, so name order spreads a group of tests over every
# shard; the list keeps the few tests that take tens of seconds each from
# coming together in one shard when a new test moves the name order. Each
# shard is its own test binary, with its own 10-minute limit.
#
# Usage: go-test-shard.sh <shard> <shards>   (shard counts from 1)
set -euo pipefail

shard=$1
shards=$2
slow_file="$(dirname "$0")/go-test-shard-slow.txt"

# The shards split the tests of one package. A second package would be in no
# shard, so it stops the run instead.
packages=$(go list ./...)
if [ "$(printf '%s\n' "$packages" | wc -l)" -ne 1 ]; then
    printf 'go-test-shard.sh splits one package; found:\n%s\n' "$packages" >&2
    exit 1
fi

# A command substitution, not a process substitution, so set -e stops the run
# when the list fails part way.
list=$(go test -list '.*' .)
mapfile -t names < <(printf '%s\n' "$list" | grep -E '^(Test|Example|Fuzz)' | LC_ALL=C sort)
if [ "${#names[@]}" -eq 0 ]; then
    echo 'go-test-shard.sh: go test -list found no test' >&2
    exit 1
fi

# The slow list without its comments and blank lines.
mapfile -t slow < <(sed -e 's/#.*//' -e 's/[[:space:]]//g' "$slow_file" | grep -v '^$')

declare -A is_test=() is_slow=()
for name in "${names[@]}"; do
    is_test[$name]=1
done
# A listed test that no longer exists stops the run, so a rename or a delete
# cannot leave the list naming nothing while the slow test moves back into
# name order unseen.
for name in "${slow[@]}"; do
    if [ -z "${is_test[$name]:-}" ]; then
        echo "go-test-shard.sh: $slow_file names $name, which is not a test of the package" >&2
        exit 1
    fi
    is_slow[$name]=1
done

picked=()
for i in "${!slow[@]}"; do
    if [ $((i % shards)) -eq $((shard - 1)) ]; then
        picked+=("${slow[$i]}")
    fi
done
rest=()
for name in "${names[@]}"; do
    if [ -z "${is_slow[$name]:-}" ]; then
        rest+=("$name")
    fi
done
for i in "${!rest[@]}"; do
    if [ $((i % shards)) -eq $((shard - 1)) ]; then
        picked+=("${rest[$i]}")
    fi
done
# ^()$ matches no test, and go test passes with none run.
if [ "${#picked[@]}" -eq 0 ]; then
    echo "go-test-shard.sh: shard $shard of $shards has no test" >&2
    exit 1
fi
echo "shard $shard/$shards: ${#picked[@]} of ${#names[@]} top-level tests"

pattern="^($(IFS='|'; echo "${picked[*]}"))\$"
go test -count=1 -run "$pattern" .
