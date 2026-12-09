FROM eclipse-mosquitto:2.0.22
COPY mosquitto.conf /mosquitto/config/mosquitto.conf
COPY entrypoint.sh /hf-entrypoint.sh
RUN chmod +x /hf-entrypoint.sh
EXPOSE 1883 9001
ENTRYPOINT ["/hf-entrypoint.sh"]
